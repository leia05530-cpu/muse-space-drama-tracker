import { defineAction, z, type ActionsModule } from "@hatch/space-sdk";
import { desc, eq } from "drizzle-orm";
import * as schema from "./schema";

const category = z.enum(["drama", "anime", "variety", "movie", "doc"]);
const status = z.enum(["watching", "want", "finished", "paused"]);

const showShape = z.object({
  id: z.number(),
  title: z.string(),
  platform: z.string(),
  category,
  status,
  watched: z.number(),
  total: z.number(),
  nextDate: z.string().nullable(),
  updateNote: z.string(),
  hasNew: z.boolean(),
  rating: z.number(),
  notes: z.string(),
  color: z.string(),
  updatedAt: z.string(),
});

const showInput = {
  title: z.string().trim().min(1, "请填写剧名").max(80),
  platform: z.string().trim().max(40).default(""),
  category: category.default("drama"),
  status: status.default("watching"),
  watched: z.number().int().min(0).max(9999).default(0),
  total: z.number().int().min(0).max(9999).default(0),
  nextDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
  updateNote: z.string().trim().max(60).default(""),
  hasNew: z.boolean().default(false),
  rating: z.number().int().min(0).max(5).default(0),
  notes: z.string().trim().max(500).default(""),
  color: z.string().trim().max(20).default("red"),
};

type Row = typeof schema.shows.$inferSelect;
function toShow(r: Row): z.infer<typeof showShape> {
  return {
    id: r.id, title: r.title, platform: r.platform, category: r.category,
    status: r.status, watched: r.watched, total: r.total, nextDate: r.nextDate,
    updateNote: r.updateNote, hasNew: r.hasNew === 1, rating: r.rating,
    notes: r.notes, color: r.color, updatedAt: r.updatedAt.toISOString(),
  };
}

function normalize(v: { watched: number; total: number; status: string; hasNew: boolean }) {
  const watched = v.total > 0 ? Math.min(v.watched, v.total) : v.watched;
  let st = v.status;
  if (v.total > 0 && watched >= v.total) st = "finished";
  return { watched, status: st as "watching" | "want" | "finished" | "paused", hasNew: st === "finished" ? 0 : v.hasNew ? 1 : 0 };
}

export const Actions = {
  listShows: defineAction({
    description: "列出用户追剧清单中的全部剧集及观看进度。",
    request: z.object({}),
    response: z.object({ shows: z.array(showShape) }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.shows).orderBy(desc(schema.shows.updatedAt));
      return { shows: rows.map(toShow) };
    },
  }),

  addShow: defineAction({
    description: "向追剧清单添加一部剧，含平台、已看集数、总集数与下一集更新日期。",
    request: z.object(showInput),
    response: z.object({ show: showShape }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const n = normalize(args);
      const [row] = await db.insert(schema.shows).values({
        title: args.title, platform: args.platform, category: args.category,
        status: n.status, watched: n.watched, total: args.total,
        nextDate: args.nextDate, updateNote: args.updateNote, hasNew: n.hasNew,
        rating: args.rating, notes: args.notes, color: args.color,
      }).returning();
      if (!row) throw new Error("添加失败，请重试");
      ctx.invalidateQueries();
      return { show: toShow(row) };
    },
  }),

  updateShow: defineAction({
    description: "更新一部剧的全部信息（剧名、平台、进度、更新日期、评分、备注等）。",
    request: z.object({ id: z.number().int().positive(), ...showInput }),
    response: z.object({ show: showShape }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const n = normalize(args);
      const [row] = await db.update(schema.shows).set({
        title: args.title, platform: args.platform, category: args.category,
        status: n.status, watched: n.watched, total: args.total,
        nextDate: args.nextDate, updateNote: args.updateNote, hasNew: n.hasNew,
        rating: args.rating, notes: args.notes, color: args.color,
        updatedAt: new Date(),
      }).where(eq(schema.shows.id, args.id)).returning();
      if (!row) throw new Error("这部剧不存在了");
      ctx.invalidateQueries();
      return { show: toShow(row) };
    },
  }),

  deleteShow: defineAction({
    description: "从追剧清单中删除一部剧。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.shows).where(eq(schema.shows.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  advanceEpisode: defineAction({
    description: "把一部剧的已看集数加一或减一；看完新集时清除新集标记，追平总集数时标为已完结。",
    request: z.object({ id: z.number().int().positive(), delta: z.union([z.literal(1), z.literal(-1)]) }),
    response: z.object({ show: showShape }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [cur] = await db.select().from(schema.shows).where(eq(schema.shows.id, args.id));
      if (!cur) throw new Error("这部剧不存在了");
      let watched = Math.max(0, cur.watched + args.delta);
      if (cur.total > 0) watched = Math.min(watched, cur.total);
      const finished = cur.total > 0 && watched >= cur.total;
      const [row] = await db.update(schema.shows).set({
        watched,
        hasNew: args.delta > 0 ? 0 : cur.hasNew,
        status: finished ? "finished" : cur.status === "finished" ? "watching" : cur.status === "want" && watched > 0 ? "watching" : cur.status,
        updatedAt: new Date(),
      }).where(eq(schema.shows.id, args.id)).returning();
      if (!row) throw new Error("更新失败，请重试");
      ctx.invalidateQueries();
      return { show: toShow(row) };
    },
  }),

  toggleNew: defineAction({
    description: "标记或取消标记一部剧有新集更新。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ show: showShape }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [cur] = await db.select().from(schema.shows).where(eq(schema.shows.id, args.id));
      if (!cur) throw new Error("这部剧不存在了");
      const [row] = await db.update(schema.shows).set({
        hasNew: cur.hasNew === 1 ? 0 : 1, updatedAt: new Date(),
      }).where(eq(schema.shows.id, args.id)).returning();
      if (!row) throw new Error("更新失败，请重试");
      ctx.invalidateQueries();
      return { show: toShow(row) };
    },
  }),
} satisfies ActionsModule;
