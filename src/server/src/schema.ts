import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const shows = sqliteTable("shows", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  platform: text("platform").notNull().default(""),
  category: text("category", { enum: ["drama", "anime", "variety", "movie", "doc"] })
    .notNull()
    .default("drama"),
  status: text("status", { enum: ["watching", "want", "finished", "paused"] })
    .notNull()
    .default("watching"),
  watched: integer("watched").notNull().default(0),
  total: integer("total").notNull().default(0),
  nextDate: text("next_date"),
  updateNote: text("update_note").notNull().default(""),
  hasNew: integer("has_new").notNull().default(0),
  rating: integer("rating").notNull().default(0),
  notes: text("notes").notNull().default(""),
  color: text("color").notNull().default("red"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});
