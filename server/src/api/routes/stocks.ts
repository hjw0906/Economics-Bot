import { Router } from 'express';
import { asyncHandler, getCtx } from '../http';
import {
  listStocks,
  createStock,
  updateStock,
  deleteStock,
  stockSnapshot,
  getStockPriceHistory,
} from '../../services/stocks';

export const stocksRouter = Router();

stocksRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const stocks = await listStocks({ includeDisabled: true });
    res.json({ items: stocks.map((s) => stockSnapshot(s)) });
  }),
);

stocksRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const stock = await createStock(req.body ?? {}, getCtx(res));
    res.status(201).json(stockSnapshot(stock));
  }),
);

stocksRouter.get(
  '/:id/history',
  asyncHandler(async (req, res) => {
    const rangeRaw = String(req.query.range ?? '7d');
    const range = ['24h', '7d', '30d', 'all'].includes(rangeRaw) ? (rangeRaw as '24h' | '7d' | '30d' | 'all') : '7d';
    const history = await getStockPriceHistory(req.params.id, range);
    res.json({ items: history });
  }),
);

stocksRouter.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const stock = await updateStock(req.params.id, req.body ?? {}, getCtx(res));
    res.json(stockSnapshot(stock));
  }),
);

stocksRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    await deleteStock(req.params.id, getCtx(res));
    res.json({ ok: true });
  }),
);
