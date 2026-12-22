import { Router } from 'express';
import { asyncHandler, getCtx } from '../http';
import { listShopItems, createShopItem, updateShopItem, deleteShopItem, itemSnapshot } from '../../services/shop';

export const shopRouter = Router();

shopRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const items = await listShopItems({ includeDisabled: true });
    res.json({ items: items.map((i) => itemSnapshot(i)) });
  }),
);

shopRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const item = await createShopItem(req.body ?? {}, getCtx(res));
    res.status(201).json(itemSnapshot(item));
  }),
);

shopRouter.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const item = await updateShopItem(req.params.id, req.body ?? {}, getCtx(res));
    res.json(itemSnapshot(item));
  }),
);

shopRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    await deleteShopItem(req.params.id, getCtx(res));
    res.json({ ok: true });
  }),
);
