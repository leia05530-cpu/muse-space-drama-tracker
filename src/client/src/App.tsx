import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim, setFailureNoticeText } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";

const FIELDS = actionFields<typeof Actions>();
setFailureNoticeText((_e, m) => `操作没成功：${m}`);

type Show = ApiResponse<typeof api, "listShows">["shows"][number];
type Status = Show["status"];
type Category = Show["category"];

const STATUS: Record<Status, string> = { watching: "在追", want: "想看", finished: "已完结", paused: "搁置" };
const CATEGORY: Record<Category, string> = { drama: "电视剧", anime: "动漫", variety: "综艺", movie: "电影", doc: "纪录片" };
const PLATFORMS = ["腾讯视频", "爱奇艺", "优酷", "芒果TV", "哔哩哔哩", "Netflix", "Disney+", "Apple TV+", "HBO", "央视频"];
const COLORS: Record<string, [string, string]> = {
  red: ["#e0452f", "#8f1f12"], amber: ["#f2a81d", "#9a5b06"], teal: ["#15917b", "#0b4f42"],
  blue: ["#3b6fe0", "#1c3580"], purple: ["#7c4dd6", "#3d1e7a"], pink: ["#e0508a", "#8a2350"],
  ink: ["#39415a", "#12151f"], green: ["#5b9e2e", "#2d5713"],
};
const COLOR_NAMES: Record<string, string> = { red: "放映红", amber: "琥珀", teal: "青瓷", blue: "夜蓝", purple: "紫幕", pink: "樱粉", ink: "墨黑", green: "竹青" };

function todayStr(offset = 0): string {
  const d = new Date(); d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function diffDays(date: string): number {
  const a = new Date(`${todayStr()}T00:00:00`).getTime();
  const b = new Date(`${date}T00:00:00`).getTime();
  return Math.round((b - a) / 86400000);
}
function dateLabel(date: string): string {
  const d = diffDays(date);
  const md = `${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日`;
  if (d === 0) return `今天 ${md}`;
  if (d === 1) return `明天 ${md}`;
  if (d === 2) return `后天 ${md}`;
  if (d > 2) return `${md} · ${d}天后`;
  if (d === -1) return `昨天已更新 ${md}`;
  return `${md} · 已过${-d}天`;
}
const WEEK = ["日", "一", "二", "三", "四", "五", "六"];

interface FormState {
  title: string; platform: string; category: Category; status: Status;
  watched: string; total: string; nextDate: string; updateNote: string;
  hasNew: boolean; rating: number; notes: string; color: string;
}
const emptyForm: FormState = {
  title: "", platform: "", category: "drama", status: "watching",
  watched: "0", total: "0", nextDate: "", updateNote: "", hasNew: false, rating: 0, notes: "", color: "red",
};

export function App() {
  const qc = useQueryClient();
  const showsQ = useQuery({ queryKey: ["shows"], queryFn: () => api.listShows({}) });
  const shows = useMemo(() => showsQ.data?.shows ?? [], [showsQ.data]);

  const [filter, setFilter] = useState<"all" | Status | "new">("all");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"next" | "progress" | "updated" | "rating">("next");
  const [dayFilter, setDayFilter] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Show | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [titleError, setTitleError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);

  const invalidate = () => qc.invalidateQueries({ queryKey: ["shows"] });
  const onErr = (e: unknown) => setNotice(e instanceof Error ? e.message : "操作没成功，请重试");

  const save = useMutation({
    mutationFn: async () => {
      const payload = {
        title: form.title.trim(), platform: form.platform.trim(), category: form.category,
        status: form.status, watched: Math.max(0, parseInt(form.watched) || 0),
        total: Math.max(0, parseInt(form.total) || 0),
        nextDate: form.nextDate || null, updateNote: form.updateNote.trim(),
        hasNew: form.hasNew, rating: form.rating, notes: form.notes.trim(), color: form.color,
      };
      return editing ? await api.updateShow({ id: editing.id, ...payload }) : await api.addShow(payload);
    },
    onSuccess: (r) => {
      setNotice(editing ? `已保存《${r.show.title}》` : `已添加《${r.show.title}》`);
      setFormOpen(false); setEditing(null); setForm(emptyForm);
    },
    onError: onErr, onSettled: invalidate,
  });
  const advance = useMutation({
    mutationFn: (v: { id: number; delta: 1 | -1 }) => api.advanceEpisode(v),
    onSuccess: (r, v) => setNotice(v.delta > 0
      ? (r.show.status === "finished" ? `《${r.show.title}》追完了 🎉` : `《${r.show.title}》已看到第 ${r.show.watched} 集`)
      : `《${r.show.title}》退回第 ${r.show.watched} 集`),
    onError: onErr, onSettled: invalidate,
  });
  const toggleNew = useMutation({
    mutationFn: (id: number) => api.toggleNew({ id }),
    onSuccess: (r) => setNotice(r.show.hasNew ? `《${r.show.title}》已标记新集` : `《${r.show.title}》已取消新集标记`),
    onError: onErr, onSettled: invalidate,
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteShow({ id }),
    onSuccess: () => { setNotice("已删除"); setConfirmDelete(null); },
    onError: onErr, onSettled: invalidate,
  });

  const stats = useMemo(() => ({
    watching: shows.filter((s) => s.status === "watching").length,
    fresh: shows.filter((s) => s.hasNew).length,
    week: shows.filter((s) => s.nextDate && diffDays(s.nextDate) >= 0 && diffDays(s.nextDate) < 7 && s.status !== "finished").length,
    episodes: shows.reduce((n, s) => n + s.watched, 0),
  }), [shows]);

  const newShows = shows.filter((s) => s.hasNew && s.status !== "finished");
  const upcoming = useMemo(() => shows
    .filter((s) => s.nextDate && s.status !== "finished" && diffDays(s.nextDate) >= 0)
    .sort((a, b) => (a.nextDate ?? "").localeCompare(b.nextDate ?? "")), [shows]);
  const nextUp = upcoming[0];

  const visible = useMemo(() => {
    let list = shows.filter((s) => {
      if (filter === "new" && !s.hasNew) return false;
      if (filter !== "all" && filter !== "new" && s.status !== filter) return false;
      if (dayFilter && s.nextDate !== dayFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        if (!`${s.title} ${s.platform} ${s.notes}`.toLowerCase().includes(q)) return false;
      }
      return true;
    });
    list = [...list].sort((a, b) => {
      if (sort === "rating") return b.rating - a.rating;
      if (sort === "updated") return b.updatedAt.localeCompare(a.updatedAt);
      if (sort === "progress") {
        const p = (s: Show) => (s.total > 0 ? s.watched / s.total : 0);
        return p(b) - p(a);
      }
      if (a.hasNew !== b.hasNew) return a.hasNew ? -1 : 1;
      const da = a.nextDate ? diffDays(a.nextDate) : 9999;
      const db = b.nextDate ? diffDays(b.nextDate) : 9999;
      return (da < 0 ? da + 5000 : da) - (db < 0 ? db + 5000 : db);
    });
    return list;
  }, [shows, filter, search, sort, dayFilter]);

  function openAdd() { setEditing(null); setForm(emptyForm); setTitleError(""); setFormOpen(true); }
  function openEdit(s: Show) {
    setEditing(s);
    setForm({
      title: s.title, platform: s.platform, category: s.category, status: s.status,
      watched: String(s.watched), total: String(s.total), nextDate: s.nextDate ?? "",
      updateNote: s.updateNote, hasNew: s.hasNew, rating: s.rating, notes: s.notes, color: s.color,
    });
    setTitleError(""); setFormOpen(true);
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!form.title.trim()) { setTitleError("请填写剧名"); return; }
    setTitleError(""); save.mutate();
  }
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm((f) => ({ ...f, [k]: v }));

  const tabs: { key: "all" | Status | "new"; label: string; count: number }[] = [
    { key: "all", label: "全部", count: shows.length },
    { key: "new", label: "有新集", count: stats.fresh },
    { key: "watching", label: "在追", count: stats.watching },
    { key: "want", label: "想看", count: shows.filter((s) => s.status === "want").length },
    { key: "paused", label: "搁置", count: shows.filter((s) => s.status === "paused").length },
    { key: "finished", label: "已完结", count: shows.filter((s) => s.status === "finished").length },
  ];

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto w-full max-w-3xl px-4 pb-28 pt-5">
        {/* Hero */}
        <section aria-label="今晚看什么" className="overflow-hidden rounded-3xl bg-[var(--ink)] text-white shadow-lg">
          <div className="px-5 pb-5 pt-6">
            <p className="text-xs tracking-[0.3em] text-white/50">今 晚 放 映</p>
            {showsQ.isPending ? (
              <p className="mt-3 text-white/70">正在打开片单…</p>
            ) : newShows.length > 0 ? (
              <>
                <h1 className="font-display mt-2 text-2xl font-bold leading-snug">
                  {newShows.length} 部剧有新集等你
                </h1>
                <div className="mt-4 space-y-2">
                  {newShows.slice(0, 3).map((s) => (
                    <div key={s.id} className="flex items-center gap-3 rounded-2xl bg-white/10 px-3 py-2.5">
                      <Poster show={s} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{s.title}</p>
                        <p className="text-xs text-white/60">下一集 · 第 {s.watched + 1} 集{s.platform ? ` · ${s.platform}` : ""}</p>
                      </div>
                      <button type="button" aria-label={`看完《${s.title}》一集`}
                        disabled={advance.isPending}
                        onClick={() => advance.mutate({ id: s.id, delta: 1 })}
                        className="shrink-0 rounded-full bg-[var(--accent)] px-3.5 py-2 text-sm font-semibold text-white active:opacity-80">
                        看完一集
                      </button>
                    </div>
                  ))}
                  {newShows.length > 3 && <p className="text-xs text-white/50">还有 {newShows.length - 3} 部，在下方「有新集」里看</p>}
                </div>
              </>
            ) : nextUp ? (
              <>
                <h1 className="font-display mt-2 text-2xl font-bold leading-snug">
                  下一部更新：《{nextUp.title}》
                </h1>
                <p className="mt-2 text-sm text-white/70">
                  第 {nextUp.watched + 1} 集 · {nextUp.nextDate ? dateLabel(nextUp.nextDate) : ""}
                  {nextUp.updateNote ? ` · ${nextUp.updateNote}` : ""}
                  {nextUp.platform ? ` · ${nextUp.platform}` : ""}
                </p>
                <p className="mt-1 text-sm text-white/50">暂时没有新集标记，更新了记得点「标记新集」。</p>
              </>
            ) : shows.length > 0 ? (
              <>
                <h1 className="font-display mt-2 text-2xl font-bold leading-snug">片单已就绪</h1>
                <p className="mt-2 text-sm text-white/70">给在追的剧填上下一集更新日期，这里就会提醒你今晚看什么。</p>
              </>
            ) : (
              <>
                <h1 className="font-display mt-2 text-2xl font-bold leading-snug">把正在追的剧放进来</h1>
                <p className="mt-2 text-sm leading-relaxed text-white/70">
                  记下看到第几集、下一集哪天更新；新集一到就标记，今晚看什么一眼就知道。
                </p>
              </>
            )}
            <button type="button" onClick={openAdd}
              className="mt-5 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-[#161a26] active:opacity-80">
              ＋ 添加剧集
            </button>
          </div>
          <div className="flex border-t border-dashed border-white/25 text-center">
            {[
              [stats.watching, "在追"], [stats.fresh, "有新集"],
              [stats.week, "本周更新"], [stats.episodes, "已看集数"],
            ].map(([n, label]) => (
              <div key={label} className="flex-1 py-3">
                <p className="font-display text-xl font-bold">{n}</p>
                <p className="text-[11px] text-white/50">{label}</p>
              </div>
            ))}
          </div>
        </section>

        {notice && (
          <p role="status" className="mt-3 rounded-xl bg-[var(--surface)] px-4 py-2.5 text-sm shadow-sm">{notice}</p>
        )}
        {showsQ.isError && (
          <div className="mt-3 rounded-xl bg-[var(--surface)] px-4 py-3 text-sm shadow-sm">
            片单没加载出来。
            <button type="button" className="ml-2 font-semibold text-[var(--accent)]" onClick={() => showsQ.refetch()}>重试</button>
          </div>
        )}

        {/* Week strip */}
        {shows.length > 0 && (
          <section aria-label="未来七天更新" className="mt-5">
            <div className="flex items-baseline justify-between">
              <h2 className="font-display text-lg font-bold">未来七天</h2>
              {dayFilter && (
                <button type="button" onClick={() => setDayFilter(null)} className="text-sm font-medium text-[var(--accent)]">
                  清除日期筛选
                </button>
              )}
            </div>
            <div className="mt-2 grid grid-cols-7 gap-1.5">
              {Array.from({ length: 7 }, (_, i) => {
                const ds = todayStr(i);
                const d = new Date(`${ds}T00:00:00`);
                const dayShows = shows.filter((s) => s.nextDate === ds && s.status !== "finished");
                const active = dayFilter === ds;
                return (
                  <button key={ds} type="button" aria-pressed={active}
                    aria-label={`${i === 0 ? "今天" : `周${WEEK[d.getDay()]}`} ${d.getDate()}日，${dayShows.length} 部更新`}
                    onClick={() => setDayFilter(active ? null : ds)}
                    className={`rounded-2xl px-1 py-2.5 text-center shadow-sm transition ${active ? "bg-[var(--accent)] text-white" : "bg-[var(--surface)]"}`}>
                    <span className={`block text-[11px] ${active ? "text-white/80" : "text-[var(--dim)]"}`}>
                      {i === 0 ? "今天" : `周${WEEK[d.getDay()]}`}
                    </span>
                    <span className="font-display block text-lg font-bold leading-tight">{d.getDate()}</span>
                    <span className="mt-0.5 flex h-2 items-center justify-center gap-0.5">
                      {dayShows.slice(0, 3).map((s) => (
                        <span key={s.id} className={`h-1.5 w-1.5 rounded-full ${active ? "bg-white" : "bg-[var(--accent)]"}`} />
                      ))}
                    </span>
                    {dayShows.length > 0 && (
                      <span className={`mt-0.5 block truncate text-[10px] leading-tight ${active ? "text-white/85" : "text-[var(--dim)]"}`}>
                        {dayShows[0]?.title}{dayShows.length > 1 ? ` 等${dayShows.length}部` : ""}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Filters */}
        {shows.length > 0 && (
          <section aria-label="筛选与搜索" className="mt-6">
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="按状态筛选">
              {tabs.map((t) => (
                <button key={t.key} type="button" role="tab" aria-selected={filter === t.key}
                  onClick={() => setFilter(t.key)}
                  className={`rounded-full px-3.5 py-1.5 text-sm font-medium shadow-sm ${filter === t.key ? "bg-[var(--ink)] text-white" : "bg-[var(--surface)] text-[var(--dim)]"}`}>
                  {t.label} <span className="opacity-60">{t.count}</span>
                </button>
              ))}
            </div>
            <div className="mt-3 flex gap-2">
              <input aria-label="搜索剧名、平台或备注" placeholder="搜索剧名 / 平台 / 备注"
                value={search} onChange={(e) => setSearch(e.target.value)}
                className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-sm outline-none focus:border-[var(--accent)]" />
              <select aria-label="排序方式" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}
                className="shrink-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2.5 text-sm outline-none">
                <option value="next">按更新时间</option>
                <option value="progress">按进度</option>
                <option value="rating">按评分</option>
                <option value="updated">最近操作</option>
              </select>
            </div>
          </section>
        )}

        {/* List */}
        <section aria-label="剧集列表" className="mt-4 space-y-3">
          {!showsQ.isPending && shows.length === 0 && (
            <div className="rounded-3xl bg-[var(--surface)] px-6 py-10 text-center shadow-sm">
              <p className="font-display text-xl font-bold">片单还是空的</p>
              <p className="mx-auto mt-2 max-w-xs text-sm leading-relaxed text-[var(--dim)]">
                添加你正在追的第一部剧：填剧名、看到第几集、下一集哪天更新，之后每看完一集点一下「＋1 集」就行。
              </p>
              <button type="button" onClick={openAdd}
                className="mt-5 rounded-full bg-[var(--accent)] px-6 py-3 text-sm font-semibold text-[var(--on-accent)] active:opacity-80">
                添加第一部剧
              </button>
            </div>
          )}
          {shows.length > 0 && visible.length === 0 && (
            <div className="rounded-3xl bg-[var(--surface)] px-6 py-10 text-center shadow-sm">
              <p className="font-display text-lg font-bold">这个筛选下没有剧</p>
              <p className="mt-1.5 text-sm text-[var(--dim)]">换个分类或清掉搜索词试试。</p>
              <button type="button" onClick={() => { setFilter("all"); setSearch(""); setDayFilter(null); }}
                className="mt-4 rounded-full bg-[var(--surface2)] px-5 py-2.5 text-sm font-semibold active:opacity-80">
                查看全部
              </button>
            </div>
          )}
          {visible.map((s) => (
            <ShowCard key={s.id} show={s}
              busy={advance.isPending || toggleNew.isPending || remove.isPending}
              confirming={confirmDelete === s.id}
              onAdvance={(delta) => advance.mutate({ id: s.id, delta })}
              onToggleNew={() => toggleNew.mutate(s.id)}
              onEdit={() => openEdit(s)}
              onDeleteAsk={() => setConfirmDelete(s.id)}
              onDeleteCancel={() => setConfirmDelete(null)}
              onDelete={() => remove.mutate(s.id)} />
          ))}
        </section>

        <p className="mt-8 text-center text-xs leading-relaxed text-[var(--dim)]">
          更新日期与新集标记由你手动维护——平台改档时，编辑剧集改一下日期即可。
        </p>
      </main>

      {/* Floating add */}
      {shows.length > 0 && !formOpen && (
        <button type="button" onClick={openAdd} aria-label="添加剧集"
          className="bottom-safe-offset-5 fixed right-5 z-20 flex h-14 w-14 items-center justify-center rounded-full bg-[var(--accent)] text-2xl font-light text-white shadow-xl active:opacity-85">
          ＋
        </button>
      )}

      {/* Form sheet */}
      {formOpen && (
        <div className="fixed inset-0 z-30 flex items-end justify-center bg-black/50 sm:items-center" role="dialog" aria-modal="true" aria-label={editing ? "编辑剧集" : "添加剧集"}>
          <form onSubmit={submit} className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-[var(--surface)] px-5 pb-safe pt-5 shadow-2xl sm:rounded-3xl">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold">{editing ? "编辑剧集" : "添加剧集"}</h2>
              <button type="button" aria-label="关闭" onClick={() => setFormOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--surface2)] text-lg">✕</button>
            </div>

            <div className="mt-4 space-y-4 pb-6">
              <div>
                <label htmlFor="f-title" className="text-sm font-medium">剧名 *</label>
                <input id="f-title" {...FIELDS.addShow.title} placeholder="例如：某某传 / 某部番"
                  value={form.title} onChange={(e) => set("title", e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 outline-none focus:border-[var(--accent)]" />
                {titleError && <p role="alert" className="mt-1 text-sm text-[var(--accent)]">{titleError}</p>}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="f-platform" className="text-sm font-medium">平台</label>
                  <input id="f-platform" {...FIELDS.addShow.platform} list="platforms" placeholder="在哪看"
                    value={form.platform} onChange={(e) => set("platform", e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 outline-none focus:border-[var(--accent)]" />
                  <datalist id="platforms">{PLATFORMS.map((p) => <option key={p} value={p} />)}</datalist>
                </div>
                <div>
                  <label htmlFor="f-category" className="text-sm font-medium">类型</label>
                  <select id="f-category" value={form.category} onChange={(e) => set("category", e.target.value as Category)}
                    className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 outline-none">
                    {(Object.keys(CATEGORY) as Category[]).map((c) => <option key={c} value={c}>{CATEGORY[c]}</option>)}
                  </select>
                </div>
              </div>

              <div>
                <span className="text-sm font-medium">状态</span>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {(Object.keys(STATUS) as Status[]).map((st) => (
                    <button key={st} type="button" aria-pressed={form.status === st} onClick={() => set("status", st)}
                      className={`rounded-full px-4 py-2 text-sm font-medium ${form.status === st ? "bg-[var(--ink)] text-white" : "bg-[var(--surface2)] text-[var(--dim)]"}`}>
                      {STATUS[st]}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="f-watched" className="text-sm font-medium">已看集数</label>
                  <input id="f-watched" {...FIELDS.addShow.watched} inputMode="numeric"
                    value={form.watched} onChange={(e) => set("watched", e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 outline-none focus:border-[var(--accent)]" />
                </div>
                <div>
                  <label htmlFor="f-total" className="text-sm font-medium">总集数（0=未知）</label>
                  <input id="f-total" {...FIELDS.addShow.total} inputMode="numeric"
                    value={form.total} onChange={(e) => set("total", e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 outline-none focus:border-[var(--accent)]" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="f-next" className="text-sm font-medium">下一集更新日期</label>
                  <input id="f-next" type="date" value={form.nextDate} onChange={(e) => set("nextDate", e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 outline-none focus:border-[var(--accent)]" />
                </div>
                <div>
                  <label htmlFor="f-note" className="text-sm font-medium">更新节奏</label>
                  <input id="f-note" {...FIELDS.addShow.updateNote} placeholder="如：每周五 20:00"
                    value={form.updateNote} onChange={(e) => set("updateNote", e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 outline-none focus:border-[var(--accent)]" />
                </div>
              </div>
              {form.nextDate && (
                <div className="flex flex-wrap gap-1.5">
                  {[7, 14].map((d) => (
                    <button key={d} type="button"
                      onClick={() => {
                        const dt = new Date(`${form.nextDate}T00:00:00`); dt.setDate(dt.getDate() + d);
                        set("nextDate", `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`);
                      }}
                      className="rounded-full bg-[var(--surface2)] px-3 py-1.5 text-xs font-medium">
                      更新日期 +{d} 天
                    </button>
                  ))}
                  <button type="button" onClick={() => set("nextDate", "")}
                    className="rounded-full bg-[var(--surface2)] px-3 py-1.5 text-xs font-medium">清除日期</button>
                </div>
              )}

              <label className="flex items-center gap-3 rounded-xl bg-[var(--bg)] px-3.5 py-3">
                <input type="checkbox" checked={form.hasNew} onChange={(e) => set("hasNew", e.target.checked)}
                  className="h-5 w-5 accent-[#e0452f]" />
                <span className="text-sm"><span className="font-medium">已有新集</span><span className="text-[var(--dim)]"> —— 在首页置顶提醒</span></span>
              </label>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <span className="text-sm font-medium">我的评分</span>
                  <div className="mt-1.5 flex gap-0.5" role="radiogroup" aria-label="我的评分">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button key={n} type="button" role="radio" aria-checked={form.rating === n}
                        aria-label={`${n} 星`} onClick={() => set("rating", form.rating === n ? 0 : n)}
                        className={`flex h-9 w-9 items-center justify-center text-xl ${n <= form.rating ? "text-[var(--amber)]" : "text-[var(--border)]"}`}>
                        ★
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <span className="text-sm font-medium">海报颜色</span>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {Object.entries(COLORS).map(([key, [c]]) => (
                      <button key={key} type="button" aria-label={`海报颜色 ${COLOR_NAMES[key]}`}
                        aria-pressed={form.color === key} onClick={() => set("color", key)}
                        style={{ background: c }}
                        className={`h-8 w-8 rounded-full ${form.color === key ? "ring-2 ring-[var(--text)] ring-offset-2 ring-offset-[var(--surface)]" : ""}`} />
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label htmlFor="f-notes" className="text-sm font-medium">备注</label>
                <textarea id="f-notes" {...FIELDS.addShow.notes} rows={2} placeholder="看到哪了、和谁一起看、避雷提醒…"
                  value={form.notes} onChange={(e) => set("notes", e.target.value)}
                  className="mt-1.5 w-full resize-none rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 outline-none focus:border-[var(--accent)]" />
              </div>

              <button type="submit" disabled={save.isPending}
                className="w-full rounded-full bg-[var(--accent)] py-3.5 text-base font-semibold text-[var(--on-accent)] active:opacity-85 disabled:opacity-50">
                {save.isPending ? "保存中…" : editing ? "保存修改" : "加入片单"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function Poster({ show, size = "md" }: { show: Show; size?: "sm" | "md" }) {
  const [c1, c2] = COLORS[show.color] ?? COLORS.red ?? ["#e0452f", "#8f1f12"];
  const chars = show.title.replace(/[\s《》「」]/g, "").slice(0, 2) || "剧";
  return (
    <div aria-hidden="true"
      style={{ background: `linear-gradient(150deg, ${c1}, ${c2})` }}
      className={`font-display flex shrink-0 items-center justify-center rounded-xl font-bold text-white shadow-inner ${size === "sm" ? "h-11 w-9 text-sm" : "h-[72px] w-[54px] text-lg"}`}>
      <span className="px-1 text-center leading-tight">{chars}</span>
    </div>
  );
}

function ShowCard(props: {
  show: Show; busy: boolean; confirming: boolean;
  onAdvance: (d: 1 | -1) => void; onToggleNew: () => void; onEdit: () => void;
  onDeleteAsk: () => void; onDeleteCancel: () => void; onDelete: () => void;
}) {
  const s = props.show;
  const pct = s.total > 0 ? Math.round((s.watched / s.total) * 100) : null;
  const overdue = s.nextDate ? diffDays(s.nextDate) < 0 : false;
  return (
    <article className="overflow-hidden rounded-3xl bg-[var(--surface)] shadow-sm">
      <div className="flex gap-3.5 px-4 pt-4">
        <Poster show={s} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2">
            <h3 className="font-display min-w-0 flex-1 text-lg font-bold leading-snug">{s.title}</h3>
            {s.hasNew && s.status !== "finished" && (
              <span className="shrink-0 rounded-full bg-[var(--accent)] px-2 py-0.5 text-[11px] font-bold tracking-wide text-white">NEW 新集</span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-[var(--dim)]">
            {[s.platform, CATEGORY[s.category], STATUS[s.status]].filter(Boolean).join(" · ")}
            {s.rating > 0 && <span className="ml-1.5 text-[var(--amber)]">{"★".repeat(s.rating)}</span>}
          </p>
          <p className="mt-1.5 text-sm">
            {s.status === "finished"
              ? <span className="font-medium text-[var(--green)]">已看完{s.total > 0 ? ` · 共 ${s.total} 集` : ` · ${s.watched} 集`}</span>
              : <>已看 <span className="font-display text-base font-bold">{s.watched}</span>
                  {s.total > 0 ? <> / {s.total} 集</> : <> 集</>}
                  <span className="text-[var(--dim)]"> · 下一集第 {s.watched + 1} 集</span></>}
          </p>
          {(s.nextDate || s.updateNote) && s.status !== "finished" && (
            <p className={`mt-0.5 text-sm ${overdue ? "font-medium text-[var(--accent)]" : "text-[var(--dim)]"}`}>
              {s.nextDate ? dateLabel(s.nextDate) : ""}{s.nextDate && s.updateNote ? " · " : ""}{s.updateNote}
              {overdue && !s.hasNew ? "（可能已更新）" : ""}
            </p>
          )}
          {s.notes && <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">{s.notes}</p>}
        </div>
      </div>

      {pct !== null && (
        <div className="px-4 pt-3">
          <div className="h-1.5 overflow-hidden rounded-full bg-[var(--surface2)]" role="progressbar"
            aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`《${s.title}》观看进度 ${pct}%`}>
            <div className={`h-full rounded-full ${s.status === "finished" ? "bg-[var(--green)]" : "bg-[var(--accent)]"}`} style={{ width: `${pct}%` }} />
          </div>
        </div>
      )}

      <div className="mt-3.5 flex items-stretch border-t border-dashed border-[var(--border)]">
        <button type="button" aria-label={`《${s.title}》少看一集`} disabled={props.busy || s.watched === 0}
          onClick={() => props.onAdvance(-1)}
          className="flex-1 py-3 text-sm font-medium text-[var(--dim)] active:bg-[var(--surface2)] disabled:opacity-35">－1 集</button>
        <div className="ticket-dash" aria-hidden="true" />
        <button type="button" aria-label={`《${s.title}》看完一集`} disabled={props.busy || s.status === "finished"}
          onClick={() => props.onAdvance(1)}
          className="flex-[1.4] py-3 text-sm font-bold text-[var(--accent)] active:bg-[var(--surface2)] disabled:opacity-35">
          {s.status === "finished" ? "已追完" : "＋1 集 看完了"}
        </button>
        <div className="ticket-dash" aria-hidden="true" />
        <button type="button" aria-label={s.hasNew ? `取消《${s.title}》新集标记` : `标记《${s.title}》有新集`}
          disabled={props.busy || s.status === "finished"} onClick={props.onToggleNew}
          className={`flex-1 py-3 text-sm font-medium active:bg-[var(--surface2)] disabled:opacity-35 ${s.hasNew ? "text-[var(--dim)]" : "text-[var(--amber)]"}`}>
          {s.hasNew ? "取消新集" : "标记新集"}
        </button>
        <div className="ticket-dash" aria-hidden="true" />
        <button type="button" aria-label={`编辑《${s.title}》`} onClick={props.onEdit}
          className="flex-1 py-3 text-sm font-medium text-[var(--dim)] active:bg-[var(--surface2)]">编辑</button>
      </div>

      {props.confirming ? (
        <div className="flex items-center gap-2 border-t border-[var(--border)] bg-[var(--bg)] px-4 py-3">
          <p className="flex-1 text-sm">删除《{s.title}》？进度也会一起删掉。</p>
          <button type="button" onClick={props.onDeleteCancel}
            className="rounded-full bg-[var(--surface2)] px-4 py-2 text-sm font-medium">取消</button>
          <button type="button" aria-label={`确认删除《${s.title}》`} disabled={props.busy} onClick={props.onDelete}
            className="rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white">删除</button>
        </div>
      ) : (
        <button type="button" aria-label={`删除《${s.title}》`} onClick={props.onDeleteAsk}
          className="w-full border-t border-[var(--border)] py-2 text-xs text-[var(--dim)] active:bg-[var(--surface2)]">
          删除这部剧
        </button>
      )}
    </article>
  );
}
