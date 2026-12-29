/** Part D. Mounted at /api/notifications. Open to every signed-in user: each sees what their modules and department allow. */
import { Router } from 'express';
import mongoose from 'mongoose';
import { Notification } from '../../models/index.js';
import { visibleNotifications } from '../../core/audit.js';
import { scopedEmployeeIds } from '../../core/bootstrap.js';
import { notFound } from '../../core/errors.js';
import { parse, z } from '../../core/validate.js';

const Query = z.object({ limit: z.coerce.number({ error: 'Use a number' }).int('Use a whole number').min(1, 'Use at least 1').max(500, 'Use at most 500').default(200) });

const visible = async (req) => visibleNotifications(req, await scopedEmployeeIds(req));
const countUnread = (req, filter) => Notification.countDocuments({ ...filter, readBy: { $ne: req.auth.user._id } });

export const router = Router()
  .get('/', async (req, res) => {
    const { limit } = parse(Query, req.query); const filter = await visible(req);
    const [list, unread] = await Promise.all([Notification.find(filter).sort('-at -_id').limit(limit).lean(), countUnread(req, filter)]);
    res.json({ rows: list.map((n) => ({ id: String(n._id), category: n.category, title: n.title, body: n.body, link: n.link, at: n.at, read: n.readBy.includes(req.auth.user._id) })), unread });
  })
  .post('/read-all', async (req, res) => {
    await Notification.updateMany({ ...(await visible(req)), readBy: { $ne: req.auth.user._id } }, { $addToSet: { readBy: req.auth.user._id } });
    res.json({ unread: 0 });
  })
  .post('/:id/read', async (req, res) => {
    const filter = await visible(req); const known = mongoose.isValidObjectId(req.params.id);
    const r = known && await Notification.updateOne({ ...filter, _id: req.params.id }, { $addToSet: { readBy: req.auth.user._id } });
    if (!r?.matchedCount) throw notFound();
    res.json({ unread: await countUnread(req, filter) });
  });
