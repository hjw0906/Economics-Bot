import { Router } from 'express';
import { asyncHandler } from '../http';
import { getDashboardOverview } from '../../services/dashboard';

export const dashboardRouter = Router();

dashboardRouter.get(
  '/overview',
  asyncHandler(async (req, res) => {
    const days = Number(req.query.days ?? 30);
    const overview = await getDashboardOverview(Number.isFinite(days) ? days : 30);
    res.json(overview);
  }),
);
