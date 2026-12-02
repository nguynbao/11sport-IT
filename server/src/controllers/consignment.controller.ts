import { handle } from '../shared/http';
import {
  listConsignmentRackets,
  getConsignmentRacketById,
  createConsignmentRacket,
  updateConsignmentRacket,
  updateConsignmentRacketStatus,
  deleteConsignmentRacket,
} from '../services/consignment';

export const getConsignmentRacketsHandler = handle((req, ctx) => listConsignmentRackets(ctx, req.query));
export const getConsignmentRackets_ByIdHandler = handle((req, ctx) =>
  getConsignmentRacketById(ctx, req.params.id)
);
export const postConsignmentRacketsHandler = handle((req, ctx) => createConsignmentRacket(ctx, req.body));
export const patchConsignmentRackets_ByIdHandler = handle((req, ctx) =>
  updateConsignmentRacket(ctx, req.params.id, req.body)
);
export const patchConsignmentRackets_ByIdStatusHandler = handle((req, ctx) =>
  updateConsignmentRacketStatus(ctx, req.params.id, req.body)
);
export const deleteConsignmentRackets_ByIdHandler = handle((req, ctx) =>
  deleteConsignmentRacket(ctx, req.params.id)
);
