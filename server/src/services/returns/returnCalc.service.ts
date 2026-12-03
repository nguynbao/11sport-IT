import { orderRepo, productRepo, returnExchangeRepo } from "../../repositories";
import type { IExchangeItem, IReturnItem, ReturnCondition } from "../../models/ReturnExchange";
import type { DebtStatus } from "../../models/Order";
import { ApiError } from "../../shared/errors";
import { ok, ServiceResult } from "../../shared/result";
import { buildVariantKey, resolveVariantPricing } from "../../shared/productCode";
import {
  formatProductWithVariant,
  getFloorStocks,
  getVariantFloorStocks,
  resolveExistingVariantSpec,
} from "../inventory";
import { canOverrideExchangeDowngrade, canProcessReturnOnly } from "./return.rules";

export async function prepareReturnExchangeCalculation(body: any) {
  const { orderId, orderCode, returnItems = [], exchangeItems = [] } = body || {};

  const lookupKey = String(orderId || orderCode || '').trim();
  if (!lookupKey) {
    throw new ApiError(400, 'ORDER_ID_REQUIRED', 'Vui lòng cung cấp mã đơn hàng gốc (orderId hoặc orderCode)');
  }

  const order =
    (await orderRepo.findById(lookupKey)) ||
    (await orderRepo.findOne({ orderCode: lookupKey.toUpperCase() }));

  if (!order) {
    throw new ApiError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng gốc cần trả/đổi');
  }
  if (order.status === 'DRAFT') {
    throw new ApiError(400, 'ORDER_IS_DRAFT', 'Hóa đơn đang ở trạng thái Bản nháp (chưa thanh toán), không thể thực hiện trả/đổi hàng');
  }

  if (!Array.isArray(returnItems) || returnItems.length === 0) {
    throw new ApiError(400, 'EMPTY_RETURN_ITEMS', 'Phải chọn ít nhất 1 sản phẩm trả lại');
  }

  const maxReturnableByIdx = order.items.map((it) =>
    Math.max(0, Number(it.quantity || 0) - Number(it.returnedQuantity || 0))
  );
  const allocatedByIdx = new Map<number, number>();
  const getRemainingForIdx = (idx: number) =>
    Math.max(0, (maxReturnableByIdx[idx] || 0) - (allocatedByIdx.get(idx) || 0));

  // BR-01: Phân bổ giảm giá bill (B_i = round(L_i / S * B), dòng có giá trị cuối nhận phần dư để ΣB_i = B)
  const orderSub = Math.max(
    0,
    Number(order.subtotal) ||
      order.items.reduce((s, it) => s + (it.isGift ? 0 : Math.max(0, Number(it.lineTotal) || 0)), 0)
  );
  const orderBillDisc = Math.min(orderSub, Math.max(0, Math.round(Number(order.billDiscountAmount) || 0)));
  const paidLineIndices = order.items
    .map((it, idx) => ({ it, idx }))
    .filter(({ it }) => !it.isGift && it.discountType !== 'GIFT' && (Number(it.lineTotal) || 0) > 0)
    .map(({ idx }) => idx);
  const lastPaidIdx = paidLineIndices.length > 0 ? paidLineIndices[paidLineIndices.length - 1] : -1;

  const lineNetAmountByIdx: number[] = [];
  let allocatedBillDisc = 0;
  for (let idx = 0; idx < order.items.length; idx++) {
    const it = order.items[idx];
    const lineTotal = Math.max(0, Number(it.lineTotal) || 0);
    if (it.isGift || it.discountType === 'GIFT' || lineTotal <= 0 || orderSub <= 0 || orderBillDisc <= 0) {
      lineNetAmountByIdx[idx] = lineTotal;
      continue;
    }
    let bShare = 0;
    if (idx === lastPaidIdx) {
      bShare = Math.max(0, orderBillDisc - allocatedBillDisc);
    } else {
      bShare = Math.min(
        Math.max(0, orderBillDisc - allocatedBillDisc),
        Math.round((lineTotal / orderSub) * orderBillDisc)
      );
    }
    allocatedBillDisc += bShare;
    lineNetAmountByIdx[idx] = Math.max(0, lineTotal - bShare);
  }

  // Theo dõi số tiền hàng thuần đã hoàn cho từng dòng qua các lần trả trước + trong cùng giao dịch
  const priorReturns = await returnExchangeRepo.find({ orderId: order._id }, { createdAt: 1 });
  const priorQtyByIdx = new Map<number, number>();
  const priorNetByIdx = new Map<number, number>();

  for (const pr of priorReturns) {
    for (const pItem of pr.returnItems || []) {
      const pQty = Math.max(0, Math.round(Number(pItem.quantity) || 0));
      const pLineTotal = Math.max(0, Math.round(Number(pItem.lineTotal) || 0));
      if (pQty <= 0) continue;

      const pColor = pItem.color ? String(pItem.color).trim() : '';
      const pSize = pItem.size ? String(pItem.size).trim().toUpperCase() : '';
      const pHasVar = Boolean(pColor || pSize);
      const pVarKey = buildVariantKey(pColor, pSize);

      const matchingLines = order.items
        .map((item, idx) => ({ item, idx }))
        .filter(
          ({ item }) =>
            String(item.productId) === String(pItem.productId) ||
            item.productCode === String(pItem.productCode || pItem.productId).toUpperCase()
        );
      if (matchingLines.length === 0) continue;

      let candidates = matchingLines;
      const rawLineIdx =
        (pItem as any).lineIndex !== undefined &&
        (pItem as any).lineIndex !== null &&
        (pItem as any).lineIndex !== ''
          ? Number((pItem as any).lineIndex)
          : NaN;
      const explicitMatch = Number.isInteger(rawLineIdx)
        ? matchingLines.find(({ idx, item }) => {
            if (idx !== rawLineIdx) return false;
            if (!pHasVar) return true;
            return buildVariantKey(item.color, item.size) === pVarKey;
          })
        : undefined;

      if (explicitMatch) {
        candidates = [explicitMatch];
      } else if (pHasVar) {
        const exactVar = matchingLines.filter(
          ({ item }) => buildVariantKey(item.color, item.size) === pVarKey
        );
        if (exactVar.length > 0) candidates = exactVar;
      } else {
        const defVar = matchingLines.filter(
          ({ item }) => buildVariantKey(item.color, item.size) === 'DEFAULT'
        );
        const defAvail = defVar.reduce(
          (sum, { item, idx }) =>
            sum +
            Math.max(
              0,
              Math.min(Number(item.quantity) || 0, Number(item.returnedQuantity) || 0) -
                (priorQtyByIdx.get(idx) || 0)
            ),
          0
        );
        if (defVar.length > 0 && defAvail >= pQty) {
          candidates = defVar;
        }
      }

      let leftPQty = pQty;
      let leftPLineTotal = pLineTotal;
      for (const { item, idx } of candidates) {
        if (leftPQty <= 0) break;
        const maxPriorForIdx = Math.max(
          0,
          Math.min(Number(item.quantity) || 0, Number(item.returnedQuantity) || 0)
        );
        const availPrior = Math.max(0, maxPriorForIdx - (priorQtyByIdx.get(idx) || 0));
        if (availPrior <= 0) continue;
        const takePrior = Math.min(availPrior, leftPQty);
        const shareNet =
          takePrior >= leftPQty
            ? leftPLineTotal
            : Math.min(leftPLineTotal, Math.round((takePrior / pQty) * pLineTotal));
        priorQtyByIdx.set(idx, (priorQtyByIdx.get(idx) || 0) + takePrior);
        priorNetByIdx.set(idx, (priorNetByIdx.get(idx) || 0) + shareNet);
        leftPQty -= takePrior;
        leftPLineTotal = Math.max(0, leftPLineTotal - shareNet);
      }
    }
  }

  const allocatedNetByIdx = new Map<number, number>();
  for (let idx = 0; idx < order.items.length; idx++) {
    const it = order.items[idx];
    const totalQty = Math.max(0, Number(it.quantity) || 0);
    const prevRetQty = Math.min(totalQty, Math.max(0, Number(it.returnedQuantity) || 0));
    const netLine = lineNetAmountByIdx[idx] || 0;
    const recordedPriorQty = priorQtyByIdx.get(idx) || 0;
    const recordedPriorNet = priorNetByIdx.get(idx) || 0;
    if (prevRetQty <= 0 || totalQty <= 0 || netLine <= 0) {
      allocatedNetByIdx.set(idx, 0);
    } else if (prevRetQty >= totalQty) {
      allocatedNetByIdx.set(idx, netLine);
    } else if (recordedPriorQty === prevRetQty && recordedPriorNet <= netLine) {
      allocatedNetByIdx.set(idx, recordedPriorNet);
    } else {
      allocatedNetByIdx.set(idx, Math.round((prevRetQty / totalQty) * netLine));
    }
  }

  const preparedReturnItems: IReturnItem[] = [];
  let returnListedTotal = 0;
  for (const rItem of returnItems) {
    const qty = Math.round(Number(rItem.quantity));
    if (!rItem.productId || isNaN(qty) || qty <= 0) {
      throw new ApiError(400, 'INVALID_RETURN_QUANTITY', 'Số lượng trả phải lớn hơn 0');
    }

    const rColor = rItem.color ? String(rItem.color).trim() : '';
    const rSize = rItem.size ? String(rItem.size).trim().toUpperCase() : '';
    const hasExplicitVariant = Boolean(rColor || rSize);
    const rVariantKey = buildVariantKey(rColor, rSize);

    const matchingProdEntries = order.items
      .map((item, idx) => ({ item, idx }))
      .filter(
        ({ item }) =>
          String(item.productId) === String(rItem.productId) ||
          item.productCode === String(rItem.productId).toUpperCase()
      );

    if (matchingProdEntries.length === 0) {
      throw new ApiError(
        400,
        'ITEM_NOT_IN_ORDER',
        `Sản phẩm "${rItem.productId}" không thuộc đơn hàng gốc ${order.orderCode}`
      );
    }

    const condition: ReturnCondition =
      rItem.condition === 'DAMAGED' ? 'DAMAGED' : 'GOOD';

    const rawLineIndex =
      rItem.lineIndex !== undefined && rItem.lineIndex !== null && rItem.lineIndex !== ''
        ? Number(rItem.lineIndex)
        : NaN;
    const explicitEntry = Number.isInteger(rawLineIndex)
      ? matchingProdEntries.find(({ idx, item }) => {
          if (idx !== rawLineIndex) return false;
          if (!hasExplicitVariant) return true;
          return buildVariantKey(item.color, item.size) === rVariantKey;
        })
      : undefined;

    let candidateEntries = matchingProdEntries;
    if (explicitEntry) {
      candidateEntries = [explicitEntry];
    } else if (hasExplicitVariant) {
      const exactVariantEntries = matchingProdEntries.filter(
        ({ item }) => buildVariantKey(item.color, item.size) === rVariantKey
      );
      if (exactVariantEntries.length > 0) {
        candidateEntries = exactVariantEntries;
      } else {
        const onlyDefaultInOrder = matchingProdEntries.every(
          ({ item }) => buildVariantKey(item.color, item.size) === 'DEFAULT'
        );
        if (!onlyDefaultInOrder) {
          throw new ApiError(
            400,
            'ITEM_NOT_IN_ORDER',
            `Phân loại "${[rColor, rSize].filter(Boolean).join(' - ')}" của sản phẩm "${rItem.productId}" không thuộc đơn hàng gốc ${order.orderCode}`
          );
        }
      }
    } else {
      // Client không truyền color/size: ưu tiên dòng không phân loại (DEFAULT) nếu đủ số lượng,
      // nếu không có hoặc không đủ thì tự động phân bổ sang các dòng biến thể cùng productId còn hạn mức trả.
      const defaultVariantEntries = matchingProdEntries.filter(
        ({ item }) => buildVariantKey(item.color, item.size) === 'DEFAULT'
      );
      const defaultRemaining = defaultVariantEntries.reduce(
        (sum, { idx }) => sum + getRemainingForIdx(idx),
        0
      );
      if (defaultVariantEntries.length > 0 && defaultRemaining >= qty) {
        candidateEntries = defaultVariantEntries;
      }
    }

    const totalCandidateMax = candidateEntries.reduce(
      (sum, { idx }) => sum + (maxReturnableByIdx[idx] || 0),
      0
    );
    const totalCandidateAlreadyAllocated = candidateEntries.reduce(
      (sum, { idx }) => sum + (allocatedByIdx.get(idx) || 0),
      0
    );
    const totalCandidateRemaining = Math.max(0, totalCandidateMax - totalCandidateAlreadyAllocated);

    if (qty > totalCandidateRemaining) {
      const refLine = candidateEntries[0].item;
      throw new ApiError(
        400,
        'EXCEED_RETURNABLE_QUANTITY',
        `Số lượng trả của "${refLine.productName}" (${totalCandidateAlreadyAllocated + qty}) vượt quá số lượng có thể trả (${totalCandidateMax})`,
        { productId: refLine.productId }
      );
    }

    let leftToAllocate = qty;
    for (const { item: originalLine, idx } of candidateEntries) {
      if (leftToAllocate <= 0) break;
      const avail = getRemainingForIdx(idx);
      if (avail <= 0) continue;
      const take = Math.min(avail, leftToAllocate);
      const nextAllocatedForIdx = (allocatedByIdx.get(idx) || 0) + take;
      allocatedByIdx.set(idx, nextAllocatedForIdx);
      leftToAllocate -= take;

      const totalQtyOfLine = Math.max(1, Number(originalLine.quantity) || 1);
      const netLine = lineNetAmountByIdx[idx] || 0;
      const alreadyAllocNet = allocatedNetByIdx.get(idx) || 0;
      const remainingNetForLine = Math.max(0, netLine - alreadyAllocNet);
      const isLastPieceOfLine =
        (Number(originalLine.returnedQuantity) || 0) + nextAllocatedForIdx >= totalQtyOfLine;
      const returnLineTotal = isLastPieceOfLine
        ? remainingNetForLine
        : Math.min(remainingNetForLine, Math.round((take / totalQtyOfLine) * netLine));
      allocatedNetByIdx.set(idx, alreadyAllocNet + returnLineTotal);

      let resolvedUnitCost =
        originalLine.unitCost !== undefined && originalLine.unitCost !== null
          ? Math.max(0, Math.round(Number(originalLine.unitCost) || 0))
          : undefined;
      if (resolvedUnitCost === undefined) {
        const origProd = await productRepo.findById(originalLine.productId);
        resolvedUnitCost = Math.max(0, Math.round(Number(origProd?.costPrice) || 0));
      }

      const isGiftLine =
        Boolean(originalLine.isGift) || originalLine.discountType === 'GIFT';
      returnListedTotal += isGiftLine ? 0 : returnLineTotal;

      preparedReturnItems.push({
        productId: originalLine.productId,
        productCode: originalLine.productCode,
        productName: originalLine.productName,
        color: originalLine.color || rColor,
        size: originalLine.size || rSize,
        unit: originalLine.unit,
        unitPrice: take > 0 ? Math.round(returnLineTotal / take) : originalLine.unitPrice,
        unitCost: resolvedUnitCost,
        quantity: take,
        condition,
        restocked: condition === 'GOOD',
        lineTotal: returnLineTotal,
      });
    }
  }

  // Hàng trả còn bán được (GOOD) phải khớp được DUY NHẤT 1 biến thể đang có để cộng tồn.
  // Nếu không (VD dòng bán chỉ lưu màu nhưng nay có nhiều size cùng màu), việc cộng tồn sẽ tạo biến thể mới
  // => tồn kho ảo, nên chặn sớm (trước khi ghi bất kỳ dữ liệu nào) và yêu cầu kiểm tra lại biến thể sản phẩm.
  for (const rItem of preparedReturnItems) {
    if (rItem.condition !== 'GOOD' || !(rItem.color || rItem.size)) continue;
    const restockProduct = await productRepo.findById(rItem.productId);
    if (!restockProduct) continue;
    const hasNamedVariants = getFloorStocks(restockProduct).variants.some((v) => v.color || v.size);
    if (!hasNamedVariants) continue;
    if (!resolveExistingVariantSpec(restockProduct, rItem.color, rItem.size).matched) {
      const label = [rItem.color, rItem.size].filter(Boolean).join(' - ');
      throw new ApiError(
        400,
        'RETURN_VARIANT_UNMATCHED',
        `Không xác định được biến thể hiện tại của "${rItem.productName}" (${label}) để cộng lại tồn kho. ` +
          'Vui lòng nhờ Admin kiểm tra lại biến thể (màu/size) của sản phẩm trước khi trả hàng.',
        { productId: String(rItem.productId) }
      );
    }
  }

  // Bảng cộng dồn hàng trả về còn bán được (GOOD) theo sản phẩm & biến thể — lượng này sẽ được cộng vào Kho Tầng 1 trước khi xuất đổi
  const restockedByProdId = new Map<string, number>();
  const restockedByVariant = new Map<string, number>();
  for (const rItem of preparedReturnItems) {
    if (rItem.condition === 'GOOD') {
      const rProdKey = String(rItem.productId);
      restockedByProdId.set(rProdKey, (restockedByProdId.get(rProdKey) || 0) + rItem.quantity);
      const rVarKey = `${rProdKey}__${buildVariantKey(rItem.color, rItem.size)}`;
      restockedByVariant.set(rVarKey, (restockedByVariant.get(rVarKey) || 0) + rItem.quantity);
    }
  }

  if (
    String(body?.type || '').toUpperCase() === 'EXCHANGE' &&
    (!Array.isArray(exchangeItems) || exchangeItems.length === 0)
  ) {
    throw new ApiError(
      400,
      'EMPTY_EXCHANGE_ITEMS',
      'Bạn đang chọn chế độ ĐỔI HÀNG. Vui lòng chọn ít nhất 1 sản phẩm mới muốn đổi sang'
    );
  }

  const preparedExchangeItems: IExchangeItem[] = [];
  const exchangeProductUpdates: { product: any; qty: number; color: string; size: string }[] = [];
  const cumulativeExchangeByProdId = new Map<string, number>();
  const cumulativeExchangeByVariant = new Map<string, number>();
  const autoUnpackPlans: {
    retailProduct: any;
    parentProduct: any;
    setsToUnpack: number;
    color: string;
    size: string;
  }[] = [];

  if (Array.isArray(exchangeItems) && exchangeItems.length > 0) {
    let cachedAllProducts: any[] | null = null;

    for (const eItem of exchangeItems) {
      const qty = Math.round(Number(eItem.quantity));
      if (!eItem.productId || isNaN(qty) || qty <= 0) {
        throw new ApiError(400, 'INVALID_EXCHANGE_QUANTITY', 'Số lượng sản phẩm đổi mới phải lớn hơn 0');
      }

      const rawLookup = String(eItem.productId).trim();
      const upperLookup = rawLookup.toUpperCase();
      let product =
        (await productRepo.findById(rawLookup)) ||
        (await productRepo.findOne({ code: upperLookup }));
      let matchedChildVariant: { color: string; size: string } | null = null;

      // Cho phép tra cứu sản phẩm đổi theo cả barcode hoặc mã biến thể con (variantCode)
      if (!product) {
        if (!cachedAllProducts) {
          cachedAllProducts = await productRepo.find({});
        }
        for (const p of cachedAllProducts) {
          if (
            String(p.barcode || '').trim().toUpperCase() === upperLookup ||
            String((p as any).legacyCode || '').trim().toUpperCase() === upperLookup ||
            ((p as any).legacyCodes || []).some((c: any) => String(c || '').toUpperCase() === upperLookup)
          ) {
            product = p;
            break;
          }
          const pFloors = getFloorStocks(p);
          const childVar = pFloors.variants.find(
            (v) =>
              String(v.variantCode || '').trim().toUpperCase() === upperLookup ||
              String(v.barcode || '').trim().toUpperCase() === upperLookup ||
              String(v.legacyVariantCode || '').trim().toUpperCase() === upperLookup ||
              (v.legacyVariantCodes || []).some((c: any) => String(c || '').toUpperCase() === upperLookup)
          );
          if (childVar) {
            product = p;
            matchedChildVariant = { color: childVar.color || '', size: childVar.size || '' };
            break;
          }
        }
      }

      if (!product) {
        throw new ApiError(404, 'EXCHANGE_PRODUCT_NOT_FOUND', `Không tìm thấy sản phẩm đổi mới: ${eItem.productId}`);
      }

      if (
        (!product.sellingPrice || product.sellingPrice <= 0) &&
        !(product.variants || []).some((v: any) => Number(v?.sellingPrice) > 0)
      ) {
        throw new ApiError(
          400,
          'EXCHANGE_PRODUCT_PRICE_ZERO',
          `Sản phẩm đổi mới "${product.name}" chưa có giá bán hợp lệ`
        );
      }

      const exKey = String(product._id);
      const exFloors = getFloorStocks(product);
      const rawColor = eItem.color
        ? String(eItem.color).trim()
        : matchedChildVariant?.color || '';
      const rawSize = eItem.size
        ? String(eItem.size).trim()
        : matchedChildVariant?.size || '';

      let eColor = rawColor;
      let eSize = rawSize;

      if (exFloors.variants.length > 0) {
        if (rawColor || rawSize) {
          const targetVarKey = buildVariantKey(rawColor, rawSize);
          const matchedVar = exFloors.variants.find((v) => v.variantKey === targetVarKey);
          if (matchedVar) {
            eColor = String(matchedVar.color || '').trim();
            eSize = String(matchedVar.size || '').trim();
          } else if (
            exFloors.variants.length === 1 &&
            exFloors.variants[0].variantKey === 'DEFAULT'
          ) {
            eColor = '';
            eSize = '';
          } else {
            throw new ApiError(
              400,
              'EXCHANGE_VARIANT_NOT_FOUND',
              `Phân loại "${[rawColor, rawSize].filter(Boolean).join(' - ')}" của sản phẩm đổi mới "${product.name}" không tồn tại trong kho`
            );
          }
        } else {
          // Client không truyền color/size cho sản phẩm có biến thể
          const availVariants = exFloors.variants.filter((v) => {
            const vRestocked = restockedByVariant.get(`${exKey}__${v.variantKey}`) || 0;
            return v.stockFloor1 + vRestocked > 0;
          });
          if (exFloors.variants.length === 1) {
            eColor = String(exFloors.variants[0].color || '').trim();
            eSize = String(exFloors.variants[0].size || '').trim();
          } else if (availVariants.length === 1) {
            eColor = String(availVariants[0].color || '').trim();
            eSize = String(availVariants[0].size || '').trim();
          } else if (availVariants.length > 1) {
            throw new ApiError(
              400,
              'EXCHANGE_VARIANT_REQUIRED',
              `Sản phẩm đổi mới "${product.name}" có nhiều phân loại Màu sắc / Size đang còn hàng. Vui lòng chọn cụ thể phân loại muốn đổi!`
            );
          } else {
            eColor = String(exFloors.variants[0].color || '').trim();
            eSize = String(exFloors.variants[0].size || '').trim();
          }
        }
      }

      const displayExName = formatProductWithVariant(product.name, eColor, eSize);

      const totalExchanging = (cumulativeExchangeByProdId.get(exKey) || 0) + qty;
      cumulativeExchangeByProdId.set(exKey, totalExchanging);

      const exVariantKey = `${exKey}__${buildVariantKey(eColor, eSize)}`;
      const totalExchangingVariant = (cumulativeExchangeByVariant.get(exVariantKey) || 0) + qty;
      cumulativeExchangeByVariant.set(exVariantKey, totalExchangingVariant);

      exchangeProductUpdates.push({
        product,
        qty,
        color: eColor,
        size: eSize,
      });

      // v5.0 (R8): giá hiệu lực của biến thể đổi mới
      const exPricing = resolveVariantPricing(product, eColor, eSize);
      if (exPricing.sellingPrice <= 0) {
        throw new ApiError(
          400,
          'EXCHANGE_PRODUCT_PRICE_ZERO',
          `Sản phẩm đổi mới "${displayExName}" chưa có giá bán hợp lệ`
        );
      }
      const origExUnitPrice = exPricing.sellingPrice;
      const rawExDiscType = String(eItem.discountType || 'NONE').toUpperCase();
      let exDiscType: 'NONE' | 'PERCENT' | 'AMOUNT' =
        rawExDiscType === 'PERCENT' || rawExDiscType === 'AMOUNT' ? rawExDiscType : 'NONE';
      let exDiscVal = Math.max(0, Number(eItem.discountValue) || 0);

      // Hỗ trợ client truyền trực tiếp giá muốn bán (unitPrice < originalUnitPrice)
      if (
        exDiscType === 'NONE' &&
        exDiscVal === 0 &&
        eItem.unitPrice !== undefined &&
        eItem.unitPrice !== null &&
        Number(eItem.unitPrice) >= 0 &&
        Math.round(Number(eItem.unitPrice)) < origExUnitPrice
      ) {
        exDiscType = 'AMOUNT';
        exDiscVal = Math.max(0, origExUnitPrice - Math.round(Number(eItem.unitPrice)));
      }

      if (exDiscType === 'PERCENT') {
        exDiscVal = Math.min(100, exDiscVal);
      } else if (exDiscType === 'AMOUNT') {
        exDiscVal = Math.min(origExUnitPrice, Math.round(exDiscVal));
      } else {
        exDiscVal = 0;
      }

      const exDiscPerUnit =
        exDiscType === 'PERCENT'
          ? Math.round((origExUnitPrice * exDiscVal) / 100)
          : exDiscType === 'AMOUNT'
          ? exDiscVal
          : 0;
      const effectiveExUnitPrice = Math.max(0, origExUnitPrice - exDiscPerUnit);
      const exDiscAmount = exDiscPerUnit * qty;

      preparedExchangeItems.push({
        productId: product._id,
        productCode: product.code,
        productName: displayExName,
        color: eColor,
        size: eSize,
        unit: product.unit || 'Cái',
        originalUnitPrice: origExUnitPrice,
        discountType: exDiscVal > 0 ? exDiscType : 'NONE',
        discountValue: exDiscVal > 0 ? exDiscVal : 0,
        discountAmount: exDiscAmount,
        unitPrice: effectiveExUnitPrice,
        unitCost: exPricing.costPrice,
        quantity: qty,
        lineTotal: effectiveExUnitPrice * qty,
      });
    }

    // Kiểm tra tồn Kho Tầng 1 (bao gồm hàng GOOD vừa nhận lại & hỗ trợ tự động tách Bộ -> Lẻ tại Tầng 1)
    const checkedKeys = new Set<string>();
    const plannedSetsBySetId = new Map<string, number>();

    for (const upd of exchangeProductUpdates) {
      const { product, color: eColor, size: eSize } = upd;
      const prodKey = String(product._id);
      const exFloors = getFloorStocks(product);
      const hasVariant = Boolean((eColor || eSize) && exFloors.variants.length > 0);
      const checkKey = hasVariant
        ? `${prodKey}__${buildVariantKey(eColor, eSize)}`
        : prodKey;

      if (checkedKeys.has(checkKey)) continue;
      checkedKeys.add(checkKey);

      const displayExName = formatProductWithVariant(product.name, eColor, eSize);
      const vStocks = hasVariant ? getVariantFloorStocks(product, eColor, eSize) : exFloors;
      const goodRestocked = hasVariant
        ? restockedByVariant.get(`${prodKey}__${buildVariantKey(eColor, eSize)}`) || 0
        : restockedByProdId.get(prodKey) || 0;
      const currentRetailFloor1 = vStocks.stockFloor1 + goodRestocked;
      const neededQty = hasVariant
        ? cumulativeExchangeByVariant.get(`${prodKey}__${buildVariantKey(eColor, eSize)}`) || 0
        : cumulativeExchangeByProdId.get(prodKey) || 0;

      if (currentRetailFloor1 < neededQty) {
        const parentSetId = String(product.parentSetProductId || '').trim();
        const packSize = Math.max(0, Math.round(Number(product.packSize) || 0));
        const parentProduct =
          parentSetId && packSize > 0 && parentSetId !== prodKey
            ? await productRepo.findById(parentSetId)
            : null;

        if (parentProduct && packSize > 0) {
          const shortage = neededQty - currentRetailFloor1;
          const setsNeeded = Math.ceil(shortage / packSize);
          const parentId = String(parentProduct._id);
          const parentFloors = getFloorStocks(parentProduct);
          const parentHasVariants =
            parentFloors.variants.length > 0 && Boolean(eColor || eSize);
          const parentTargetStocks = parentHasVariants
            ? getVariantFloorStocks(parentProduct, eColor, eSize)
            : parentFloors;

          const parentGoodRestocked = parentHasVariants
            ? restockedByVariant.get(`${parentId}__${buildVariantKey(eColor, eSize)}`) || 0
            : restockedByProdId.get(parentId) || 0;
          const directSetExchanging = cumulativeExchangeByProdId.get(parentId) || 0;
          const alreadyPlannedSets = plannedSetsBySetId.get(parentId) || 0;
          const parentAvailFloor1 = Math.max(
            0,
            parentTargetStocks.stockFloor1 +
              parentGoodRestocked -
              directSetExchanging -
              alreadyPlannedSets
          );
          const parentAvailFloor2 = parentTargetStocks.stockFloor2;

          if (parentAvailFloor1 < setsNeeded) {
            if (parentAvailFloor2 >= setsNeeded) {
              throw new ApiError(
                400,
                'INSUFFICIENT_SET_FLOOR1_NEED_TRANSFER',
                `Sản phẩm lẻ "${displayExName}" không đủ tại Kho Tầng 1 (còn ${currentRetailFloor1} ${product.unit || 'Cái'}, cần ${neededQty}) và Sản phẩm bộ "${parentProduct.name}" (${parentProduct.code}) đang còn ${parentAvailFloor2} ${parentProduct.unit || 'Bộ'} ở Kho Tầng 2. Vui lòng chuyển tầng Sản phẩm bộ xuống Kho Tầng 1 trước khi đổi hàng!`,
                {
                  productId: prodKey,
                  stockFloor1: String(currentRetailFloor1),
                  parentSetProductId: parentId,
                  parentSetStockFloor2: String(parentAvailFloor2),
                }
              );
            }

            throw new ApiError(
              400,
              'INSUFFICIENT_EXCHANGE_STOCK',
              `Sản phẩm đổi mới "${displayExName}" không đủ tồn tại Kho Tầng 1 (Tồn lẻ Tầng 1: ${currentRetailFloor1}, Sản phẩm bộ "${parentProduct.name}" ở Tầng 1 còn: ${parentAvailFloor1} ${parentProduct.unit || 'Bộ'} = +${parentAvailFloor1 * packSize} ${product.unit || 'Cái'}, Cần: ${neededQty})`
            );
          }

          plannedSetsBySetId.set(parentId, alreadyPlannedSets + setsNeeded);
          autoUnpackPlans.push({
            retailProduct: product,
            parentProduct,
            setsToUnpack: setsNeeded,
            color: eColor,
            size: eSize,
          });
        } else {
          const floor2Hint =
            (vStocks.stockFloor2 || 0) >= neededQty - currentRetailFloor1
              ? ` (Kho Tầng 2 đang còn ${vStocks.stockFloor2} — vui lòng chuyển tầng xuống Kho Tầng 1 trước)`
              : '';
          throw new ApiError(
            400,
            'INSUFFICIENT_EXCHANGE_STOCK',
            `Sản phẩm đổi mới "${hasVariant ? displayExName : product.name}" không đủ tồn tại Kho Tầng 1 (Tồn Tầng 1: ${currentRetailFloor1}, Cần: ${neededQty})${floor2Hint}`
          );
        }
      }
    }
  }

  const returnSubtotal = preparedReturnItems.reduce((sum, i) => sum + i.lineTotal, 0);

  // Chỉ hoàn lại phí quẹt thẻ khi TRẢ HÀNG (RETURN); khi ĐỔI HÀNG (EXCHANGE) không hoàn phí quẹt thẻ
  const isExchangeTransaction =
    String(body?.type || '').toUpperCase() === 'EXCHANGE' || preparedExchangeItems.length > 0;
  const orderCardFee = Math.max(0, Math.round(Number(order.cardFee) || 0));
  let refundedCardFee = 0;
  if (!isExchangeTransaction && orderCardFee > 0 && returnSubtotal > 0) {
    const alreadyRefundedCardFee = priorReturns.reduce(
      (sum, r) => sum + Math.max(0, Math.round(Number(r.refundedCardFee) || 0)),
      0
    );
    const remainingCardFee = Math.max(0, orderCardFee - alreadyRefundedCardFee);

    const allPaidLinesReturned = order.items.every(
      (item, idx) =>
        (Number(item.lineTotal) || 0) <= 0 ||
        (Number(item.returnedQuantity) || 0) + (allocatedByIdx.get(idx) || 0) >=
          Number(item.quantity || 0)
    );

    if (allPaidLinesReturned) {
      refundedCardFee = remainingCardFee;
    } else {
      const orderAfterBill = Math.max(0, orderSub - orderBillDisc);
      refundedCardFee =
        orderAfterBill > 0
          ? Math.min(remainingCardFee, Math.round((returnSubtotal / orderAfterBill) * orderCardFee))
          : remainingCardFee;
    }
  }

  const returnTotal = returnSubtotal + refundedCardFee;
  const exchangeTotal = preparedExchangeItems.reduce((sum, i) => sum + i.lineTotal, 0);
  // Giá trị đối chiếu đổi hàng: sản phẩm đổi mới lấy giá niêm yết khi không giảm giá (hoặc giá sau giảm nếu có nhập giảm giá)
  const exchangeListedTotal = exchangeTotal;
  const listedShortfall = Math.max(0, returnListedTotal - exchangeListedTotal);
  const isDowngrade =
    preparedExchangeItems.length > 0 && exchangeListedTotal < returnListedTotal;
  const netDifference = exchangeTotal - returnTotal;
  const refundAmount = netDifference < 0 ? Math.abs(netDifference) : 0;
  const additionalCharge = netDifference > 0 ? netDifference : 0;

  // BR-03..BR-13: Cấn trừ dư nợ của đơn gốc trước khi hoàn tiền mặt
  const debtBefore = Math.max(0, Math.round(Number(order.debtAmount) || 0));
  const initialDebt = Math.max(debtBefore, Math.round(Number(order.initialDebtAmount) || 0));
  const debtReduction =
    refundAmount > 0 && debtBefore > 0 ? Math.min(debtBefore, refundAmount) : 0;
  const cashRefund = Math.max(0, refundAmount - debtReduction);
  const debtAfter = Math.max(0, debtBefore - debtReduction);

  let debtStatusAfter: DebtStatus = order.debtStatus || 'NONE';
  if (debtReduction > 0) {
    debtStatusAfter = debtAfter === 0 ? 'SETTLED' : 'PARTIAL';
  } else if (!order.debtStatus || order.debtStatus === 'NONE') {
    debtStatusAfter =
      initialDebt <= 0 && debtAfter <= 0
        ? 'NONE'
        : debtAfter <= 0
        ? 'SETTLED'
        : (Number(order.paidAmount) || 0) <= 0
        ? 'UNPAID'
        : 'PARTIAL';
  }

  return {
    order,
    priorReturns,
    allocatedByIdx,
    autoUnpackPlans,
    preparedReturnItems,
    preparedExchangeItems,
    returnSubtotal,
    refundedCardFee,
    returnTotal,
    exchangeTotal,
    returnListedTotal,
    exchangeListedTotal,
    listedShortfall,
    isDowngrade,
    netDifference,
    refundAmount,
    additionalCharge,
    debtBefore,
    debtReduction,
    cashRefund,
    debtAfter,
    debtStatusAfter,
  };
}

// GET /api/v1/returns

// POST /api/v1/returns/calculate

// POST /api/v1/returns


export async function calculateReturnExchange(
  body: any,
  ctx?: { user?: { role?: string } }
): Promise<ServiceResult> {
  const hasExchangeItems =
    Array.isArray(body?.exchangeItems) && body.exchangeItems.length > 0;
  const reqType = String(body?.type || '').toUpperCase();
  const isReturnOnly = reqType === 'RETURN' || (!hasExchangeItems && reqType !== 'EXCHANGE');
  const userRole = String(ctx?.user?.role || '').toUpperCase();
  if (isReturnOnly && !canProcessReturnOnly(userRole)) {
    throw new ApiError(
      403,
      'RETURN_ROLE_FORBIDDEN',
      'Chỉ CEO, Admin hoặc Kế toán mới có quyền thực hiện trả hàng hoàn tiền.'
    );
  }

  const calc = await prepareReturnExchangeCalculation(body);
  const canOverrideDowngrade = canOverrideExchangeDowngrade(userRole);
  return ok(
    {
      orderId: calc.order._id,
      orderCode: calc.order.orderCode,
      returnItems: calc.preparedReturnItems,
      exchangeItems: calc.preparedExchangeItems,
      returnSubtotal: calc.returnSubtotal,
      refundedCardFee: calc.refundedCardFee,
      returnTotal: calc.returnTotal,
      exchangeTotal: calc.exchangeTotal,
      returnListedTotal: calc.returnListedTotal,
      exchangeListedTotal: calc.exchangeListedTotal,
      listedShortfall: calc.listedShortfall,
      isDowngrade: calc.isDowngrade,
      canOverrideDowngrade,
      netDifference: calc.netDifference,
      refundAmount: calc.refundAmount,
      additionalCharge: calc.additionalCharge,
      debtBefore: calc.debtBefore,
      debtReduction: calc.debtReduction,
      cashRefund: calc.cashRefund,
      debtAfter: calc.debtAfter,
      debtStatusAfter: calc.debtStatusAfter,
    },
    {}
  );
}

