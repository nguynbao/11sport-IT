import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import {
  getConsignmentRacketsHandler,
  getConsignmentRackets_ByIdHandler,
  postConsignmentRacketsHandler,
  patchConsignmentRackets_ByIdHandler,
  patchConsignmentRackets_ByIdStatusHandler,
  deleteConsignmentRackets_ByIdHandler,
} from '../controllers/consignment.controller';

export const consignmentRouter = Router();

consignmentRouter.use(requireAuth);

consignmentRouter.get('/consignment-rackets', getConsignmentRacketsHandler);
consignmentRouter.get('/consignment-rackets/:id', getConsignmentRackets_ByIdHandler);
consignmentRouter.post('/consignment-rackets', postConsignmentRacketsHandler);
consignmentRouter.patch('/consignment-rackets/:id', patchConsignmentRackets_ByIdHandler);
consignmentRouter.patch('/consignment-rackets/:id/status', patchConsignmentRackets_ByIdStatusHandler);
consignmentRouter.delete('/consignment-rackets/:id', deleteConsignmentRackets_ByIdHandler);
