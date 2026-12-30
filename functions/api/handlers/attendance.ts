import type { AttendanceRecord, AttendanceTodo } from '../../../src/types';
import {
  computeWorkedMinutes,
  isAttendanceStatus,
  isAttendanceWorkMode,
} from '../../../src/utils/attendance';
import { isValidDateOnly } from '../../../src/utils/finance';
import type { ApiHandlerContext } from './types';

function mapRecordRow(row: Record<string, unknown>): AttendanceRecord {
  return {
    id: String(row.id),
    memberId: String(row.member_id),
    memberName: String(row.member_name || ''),
    groupCode: String(row.group_code || 'HQ'),
    workDate: String(row.work_date),
    workMode: isAttendanceWorkMode(row.work_mode) ? row.work_mode : 'office',
    workLocationNote: String(row.work_location_note || ''),
    clockInAt: row.clock_in_at ? String(row.clock_in_at) : null,
    clockOutAt: row.clock_out_at ? String(row.clock_out_at) : null,
    breakMinutes: Number(row.break_minutes) || 0,
    workedMinutes: Number(row.worked_minutes) || 0,
    status: isAttendanceStatus(row.status) ? row.status : 'working',
    dailySummary: String(row.daily_summary || ''),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapTodoRow(row: Record<string, unknown>): AttendanceTodo {
  return {
    id: String(row.id),
    recordId: row.record_id ? String(row.record_id) : null,
    memberId: String(row.member_id),
    workDate: String(row.work_date),
    title: String(row.title || ''),
    isDone: Number(row.is_done) === 1,
    sortOrder: Number(row.sort_order) || 0,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

async function ensureAttendanceTables(db: ApiHandlerContext['db']): Promise<void> {
  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS attendance_records (
        id TEXT PRIMARY KEY,
        member_id TEXT NOT NULL,
        member_name TEXT NOT NULL DEFAULT '',
        group_code TEXT NOT NULL DEFAULT 'HQ',
        work_date TEXT NOT NULL,
        work_mode TEXT NOT NULL DEFAULT 'office' CHECK (work_mode IN ('office', 'remote', 'field')),
        work_location_note TEXT NOT NULL DEFAULT '',
        clock_in_at TEXT,
        clock_out_at TEXT,
        break_minutes INTEGER NOT NULL DEFAULT 60,
        worked_minutes INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'working' CHECK (status IN ('working', 'completed', 'leave', 'half_day')),
        daily_summary TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (member_id, work_date)
      )`
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS attendance_todos (
        id TEXT PRIMARY KEY,
        record_id TEXT REFERENCES attendance_records(id) ON DELETE SET NULL,
        member_id TEXT NOT NULL,
        work_date TEXT NOT NULL,
        title TEXT NOT NULL,
        is_done INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`
    ),
  ]);
}

function isMissingTableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /no such table/i.test(msg);
}

export async function handleAttendanceRoutes(ctx: ApiHandlerContext): Promise<Response | null> {
  if (!ctx.path.startsWith('/api/attendance')) return null;
  try {
    return await handleAttendanceRoutesInner(ctx);
  } catch (err) {
    if (isMissingTableError(err)) {
      await ensureAttendanceTables(ctx.db);
      return await handleAttendanceRoutesInner(ctx);
    }
    throw err;
  }
}

async function handleAttendanceRoutesInner(ctx: ApiHandlerContext): Promise<Response | null> {
  const { db, request, url, path, method, user, isAdmin, groupRoles, json, readJsonObject, insertAudit, toHex } = ctx;

  const managedGroups = new Set<string>();
  for (const [code, role] of groupRoles.entries()) {
    if (role === 'group_admin') managedGroups.add(code);
  }
  const canViewTeamMonth = isAdmin || managedGroups.size > 0;

  if (path === '/api/attendance' && method === 'GET') {
    const today = isValidDateOnly(url.searchParams.get('today'))
      ? url.searchParams.get('today')!
      : new Date().toISOString().slice(0, 10);
    const monthParam = url.searchParams.get('month')?.trim() || today.slice(0, 7);
    const monthPrefix = /^\d{4}-\d{2}$/.test(monthParam) ? `${monthParam}%` : `${today.slice(0, 7)}%`;

    const [myMonthRes, todayTodosRes, prevUnfinishedRes, teamTodayRes, teamMonthRes] = await Promise.all([
      db
        .prepare('SELECT * FROM attendance_records WHERE member_id = ? AND work_date LIKE ? ORDER BY work_date DESC')
        .bind(user.id, monthPrefix)
        .all<Record<string, unknown>>(),
      db
        .prepare('SELECT * FROM attendance_todos WHERE member_id = ? AND work_date = ? ORDER BY sort_order ASC, created_at ASC')
        .bind(user.id, today)
        .all<Record<string, unknown>>(),
      db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM attendance_todos
           WHERE member_id = ? AND is_done = 0
             AND work_date = (
               SELECT MAX(work_date) FROM attendance_todos
               WHERE member_id = ? AND work_date < ?
             )`
        )
        .bind(user.id, user.id, today)
        .first<{ cnt: number }>(),
      db
        .prepare('SELECT * FROM attendance_records WHERE work_date = ? ORDER BY group_code ASC, member_name ASC')
        .bind(today)
        .all<Record<string, unknown>>(),
      canViewTeamMonth
        ? db
            .prepare('SELECT * FROM attendance_records WHERE work_date LIKE ? ORDER BY work_date DESC, group_code ASC, member_name ASC')
            .bind(monthPrefix)
            .all<Record<string, unknown>>()
        : Promise.resolve({ results: [] as Record<string, unknown>[] }),
    ]);

    const myRecords = myMonthRes.results.map(mapRecordRow);
    const todayRecord =
      myRecords.find((r) => r.workDate === today) ??
      (await db
        .prepare('SELECT * FROM attendance_records WHERE member_id = ? AND work_date = ?')
        .bind(user.id, today)
        .first<Record<string, unknown>>()
        .then((row) => (row ? mapRecordRow(row) : null)));

    const visibleGroups = new Set<string>([user.branchCode, ...groupRoles.keys()]);
    const teamTodayRecords = teamTodayRes.results
      .map(mapRecordRow)
      .filter((r) => isAdmin || visibleGroups.has(r.groupCode));

    const teamMonthRecords = teamMonthRes.results
      .map(mapRecordRow)
      .filter((r) => isAdmin || managedGroups.has(r.groupCode) || r.memberId === user.id);

    return json({
      todayRecord,
      todayTodos: todayTodosRes.results.map(mapTodoRow),
      previousUnfinishedCount: Number(prevUnfinishedRes?.cnt) || 0,
      myRecords,
      teamTodayRecords,
      teamMonthRecords,
    });
  }

  if (path === '/api/attendance/clock-in' && method === 'POST') {
    const body = await readJsonObject(request);
    if (!body) return json({ error: 'Clock-in payload must be a JSON object.' }, 400);
    const workDate = isValidDateOnly(body.workDate) ? body.workDate : new Date().toISOString().slice(0, 10);
    const workMode = isAttendanceWorkMode(body.workMode) ? body.workMode : 'office';
    const workLocationNote = typeof body.workLocationNote === 'string' ? body.workLocationNote.trim().slice(0, 120) : '';
    const status = isAttendanceStatus(body.status) ? body.status : 'working';
    const now = new Date().toISOString();

    const existingRow = await db
      .prepare('SELECT * FROM attendance_records WHERE member_id = ? AND work_date = ?')
      .bind(user.id, workDate)
      .first<Record<string, unknown>>();

    if (existingRow) {
      const existing = mapRecordRow(existingRow);
      const clockInAt = existing.clockInAt || now;
      await db
        .prepare(
          `UPDATE attendance_records
           SET work_mode = ?, work_location_note = ?, clock_in_at = ?, status = ?, updated_at = ?
           WHERE id = ?`
        )
        .bind(workMode, workLocationNote, clockInAt, status, now, existing.id)
        .run();
      const updated = await db.prepare('SELECT * FROM attendance_records WHERE id = ?').bind(existing.id).first<Record<string, unknown>>();
      return json({ record: mapRecordRow(updated!) });
    }

    const id = `att-${Date.now()}-${toHex(crypto.getRandomValues(new Uint8Array(4)))}`;
    await db
      .prepare(
        `INSERT INTO attendance_records (
          id, member_id, member_name, group_code, work_date, work_mode, work_location_note,
          clock_in_at, clock_out_at, break_minutes, worked_minutes, status, daily_summary,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 60, 0, ?, '', ?, ?)`
      )
      .bind(id, user.id, user.fullName, user.branchCode, workDate, workMode, workLocationNote, now, status, now, now)
      .run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'attendance_clocked_in',
      targetId: id,
      detail: `Clocked in (${workDate}, ${workMode})`,
      jurisdiction: 'GLOBAL',
    });
    const created = await db.prepare('SELECT * FROM attendance_records WHERE id = ?').bind(id).first<Record<string, unknown>>();
    return json({ record: mapRecordRow(created!) }, 201);
  }

  if (path === '/api/attendance/clock-out' && method === 'POST') {
    const body = await readJsonObject(request);
    if (!body) return json({ error: 'Clock-out payload must be a JSON object.' }, 400);
    const workDate = isValidDateOnly(body.workDate) ? body.workDate : new Date().toISOString().slice(0, 10);
    const existingRow = await db
      .prepare('SELECT * FROM attendance_records WHERE member_id = ? AND work_date = ?')
      .bind(user.id, workDate)
      .first<Record<string, unknown>>();
    if (!existingRow) return json({ error: 'Please clock in before clocking out.' }, 400);
    const existing = mapRecordRow(existingRow);

    const now = new Date().toISOString();
    const breakMinutes =
      body.breakMinutes !== undefined
        ? Math.max(0, Math.min(480, Math.round(Number(body.breakMinutes) || 0)))
        : existing.breakMinutes;
    const dailySummary =
      typeof body.dailySummary === 'string' ? body.dailySummary.trim().slice(0, 1000) : existing.dailySummary;
    const workedMinutes = computeWorkedMinutes(existing.clockInAt, now, breakMinutes);

    await db
      .prepare(
        `UPDATE attendance_records
         SET clock_out_at = ?, break_minutes = ?, worked_minutes = ?, status = 'completed', daily_summary = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(now, breakMinutes, workedMinutes, dailySummary, now, existing.id)
      .run();
    await insertAudit(db, {
      actorLoginId: user.loginId,
      action: 'attendance_clocked_out',
      targetId: existing.id,
      detail: `Clocked out (${workDate}, ${workedMinutes}m)`,
      jurisdiction: 'GLOBAL',
    });
    const updated = await db.prepare('SELECT * FROM attendance_records WHERE id = ?').bind(existing.id).first<Record<string, unknown>>();
    return json({ record: mapRecordRow(updated!) });
  }

  if (path === '/api/attendance/today' && method === 'PATCH') {
    const body = await readJsonObject(request);
    if (!body) return json({ error: 'Patch payload must be a JSON object.' }, 400);
    const workDate = isValidDateOnly(body.workDate) ? body.workDate : new Date().toISOString().slice(0, 10);
    const existingRow = await db
      .prepare('SELECT * FROM attendance_records WHERE member_id = ? AND work_date = ?')
      .bind(user.id, workDate)
      .first<Record<string, unknown>>();
    if (!existingRow) return json({ error: 'Attendance record not found for this date.' }, 404);
    const existing = mapRecordRow(existingRow);

    const nextMode = isAttendanceWorkMode(body.workMode) ? body.workMode : existing.workMode;
    const nextLocation =
      typeof body.workLocationNote === 'string' ? body.workLocationNote.trim().slice(0, 120) : existing.workLocationNote;
    const nextBreak =
      body.breakMinutes !== undefined
        ? Math.max(0, Math.min(480, Math.round(Number(body.breakMinutes) || 0)))
        : existing.breakMinutes;
    const nextSummary =
      typeof body.dailySummary === 'string' ? body.dailySummary.trim().slice(0, 1000) : existing.dailySummary;
    const nextStatus = isAttendanceStatus(body.status) ? body.status : existing.status;
    const nextWorked = existing.clockOutAt
      ? computeWorkedMinutes(existing.clockInAt, existing.clockOutAt, nextBreak)
      : existing.workedMinutes;
    const now = new Date().toISOString();

    await db
      .prepare(
        `UPDATE attendance_records
         SET work_mode = ?, work_location_note = ?, break_minutes = ?, worked_minutes = ?,
             status = ?, daily_summary = ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(nextMode, nextLocation, nextBreak, nextWorked, nextStatus, nextSummary, now, existing.id)
      .run();
    const updated = await db.prepare('SELECT * FROM attendance_records WHERE id = ?').bind(existing.id).first<Record<string, unknown>>();
    return json({ record: mapRecordRow(updated!) });
  }

  if (path === '/api/attendance/todos' && method === 'POST') {
    const body = await readJsonObject(request);
    const title = typeof body?.title === 'string' ? body.title.trim().slice(0, 200) : '';
    if (!title) return json({ error: 'To-do title is required.' }, 400);
    const workDate = isValidDateOnly(body?.workDate) ? body!.workDate : new Date().toISOString().slice(0, 10);
    const rec = await db
      .prepare('SELECT id FROM attendance_records WHERE member_id = ? AND work_date = ?')
      .bind(user.id, workDate)
      .first<{ id: string }>();
    const now = new Date().toISOString();
    const id = `todo-${Date.now()}-${toHex(crypto.getRandomValues(new Uint8Array(4)))}`;
    await db
      .prepare(
        `INSERT INTO attendance_todos (id, record_id, member_id, work_date, title, is_done, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?)`
      )
      .bind(id, rec?.id ?? null, user.id, workDate, title, now, now)
      .run();
    const created = await db.prepare('SELECT * FROM attendance_todos WHERE id = ?').bind(id).first<Record<string, unknown>>();
    return json({ todo: mapTodoRow(created!) }, 201);
  }

  if (path === '/api/attendance/todos/carry-over' && method === 'POST') {
    const body = await readJsonObject(request);
    const workDate = isValidDateOnly(body?.workDate) ? body!.workDate : new Date().toISOString().slice(0, 10);
    const prevDateRow = await db
      .prepare('SELECT MAX(work_date) AS prev_date FROM attendance_todos WHERE member_id = ? AND work_date < ?')
      .bind(user.id, workDate)
      .first<{ prev_date: string | null }>();
    if (!prevDateRow?.prev_date) {
      return json({ todos: [], addedCount: 0 });
    }
    const prevUnfinished = await db
      .prepare('SELECT title FROM attendance_todos WHERE member_id = ? AND work_date = ? AND is_done = 0 ORDER BY sort_order ASC, created_at ASC')
      .bind(user.id, prevDateRow.prev_date)
      .all<{ title: string }>();
    const existingToday = await db
      .prepare('SELECT title FROM attendance_todos WHERE member_id = ? AND work_date = ?')
      .bind(user.id, workDate)
      .all<{ title: string }>();
    const existingSet = new Set(existingToday.results.map((r) => r.title));
    const toInsert = prevUnfinished.results.filter((r) => !existingSet.has(r.title));
    const now = new Date().toISOString();
    const rec = await db
      .prepare('SELECT id FROM attendance_records WHERE member_id = ? AND work_date = ?')
      .bind(user.id, workDate)
      .first<{ id: string }>();

    if (toInsert.length > 0) {
      await db.batch(
        toInsert.map((item, idx) =>
          db
            .prepare(
              `INSERT INTO attendance_todos (id, record_id, member_id, work_date, title, is_done, sort_order, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)`
            )
            .bind(
              `todo-${Date.now()}-${idx}-${toHex(crypto.getRandomValues(new Uint8Array(3)))}`,
              rec?.id ?? null,
              user.id,
              workDate,
              item.title,
              idx,
              now,
              now
            )
        )
      );
    }
    const updatedToday = await db
      .prepare('SELECT * FROM attendance_todos WHERE member_id = ? AND work_date = ? ORDER BY sort_order ASC, created_at ASC')
      .bind(user.id, workDate)
      .all<Record<string, unknown>>();
    return json({ todos: updatedToday.results.map(mapTodoRow), addedCount: toInsert.length });
  }

  const todoMatch = /^\/api\/attendance\/todos\/([A-Za-z0-9_-]+)$/.exec(path);
  if (todoMatch && method === 'PATCH') {
    const id = todoMatch[1];
    const existingRow = await db
      .prepare('SELECT * FROM attendance_todos WHERE id = ? AND member_id = ?')
      .bind(id, user.id)
      .first<Record<string, unknown>>();
    if (!existingRow) return json({ error: 'To-do item not found.' }, 404);
    const existing = mapTodoRow(existingRow);
    const body = await readJsonObject(request);
    const nextTitle =
      typeof body?.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 200) : existing.title;
    const nextDone = typeof body?.isDone === 'boolean' ? body.isDone : existing.isDone;
    const now = new Date().toISOString();
    await db
      .prepare('UPDATE attendance_todos SET title = ?, is_done = ?, updated_at = ? WHERE id = ?')
      .bind(nextTitle, nextDone ? 1 : 0, now, id)
      .run();
    const updated = await db.prepare('SELECT * FROM attendance_todos WHERE id = ?').bind(id).first<Record<string, unknown>>();
    return json({ todo: mapTodoRow(updated!) });
  }

  if (todoMatch && method === 'DELETE') {
    const id = todoMatch[1];
    await db.prepare('DELETE FROM attendance_todos WHERE id = ? AND member_id = ?').bind(id, user.id).run();
    return json({ ok: true });
  }

  return null;
}
