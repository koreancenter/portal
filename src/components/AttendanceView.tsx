import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  Building2,
  CheckCircle2,
  Circle,
  Clock,
  Download,
  History,
  Home,
  LogIn,
  LogOut,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import { apiClient } from '../lib/apiClient';
import type {
  AttendanceRecord,
  AttendanceTodo,
  AttendanceWorkMode,
  AuthUser,
  GroupMembership,
} from '../types';
import {
  exportAttendanceCsv,
  formatWorkedDuration,
  summarizeAttendanceMonth,
} from '../utils/attendance';
import { Badge, Button, Input, PageHeader, SectionCard, showToast } from './ui';

interface AttendanceViewProps {
  t: TranslationDict;
  currentUser: AuthUser;
  groupMemberships: GroupMembership[];
}

type AttendanceSubTab = 'today' | 'monthly' | 'team';

function localTodayStr(): string {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

function formatClockTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const AttendanceView: React.FC<AttendanceViewProps> = ({
  t,
  currentUser,
  groupMemberships,
}) => {
  const a = t.attendance;
  const today = useMemo(() => localTodayStr(), []);
  const [subTab, setSubTab] = useState<AttendanceSubTab>('today');
  const [month, setMonth] = useState<string>(() => today.slice(0, 7));
  const [nowClock, setNowClock] = useState<string>(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  );

  const [todayRecord, setTodayRecord] = useState<AttendanceRecord | null>(null);
  const [todayTodos, setTodayTodos] = useState<AttendanceTodo[]>([]);
  const [previousUnfinishedCount, setPreviousUnfinishedCount] = useState(0);
  const [myRecords, setMyRecords] = useState<AttendanceRecord[]>([]);
  const [teamTodayRecords, setTeamTodayRecords] = useState<AttendanceRecord[]>([]);
  const [teamMonthRecords, setTeamMonthRecords] = useState<AttendanceRecord[]>([]);

  const [workMode, setWorkMode] = useState<AttendanceWorkMode>('office');
  const [locationNote, setLocationNote] = useState('');
  const [breakMinutes, setBreakMinutes] = useState('60');
  const [dailySummary, setDailySummary] = useState('');
  const [newTodoTitle, setNewTodoTitle] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isTeamManager = useMemo(
    () =>
      currentUser.role === 'admin' ||
      groupMemberships.some((m) => m.groupRole === 'group_admin'),
    [currentUser.role, groupMemberships]
  );

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowClock(
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const loadAttendance = useCallback(async () => {
    setError(null);
    try {
      const res = await apiClient.getAttendanceOverview(today, month);
      setTodayRecord(res.todayRecord);
      setTodayTodos(res.todayTodos);
      setPreviousUnfinishedCount(res.previousUnfinishedCount);
      setMyRecords(res.myRecords);
      setTeamTodayRecords(res.teamTodayRecords);
      setTeamMonthRecords(res.teamMonthRecords);
      if (res.todayRecord) {
        setWorkMode(res.todayRecord.workMode);
        setLocationNote(res.todayRecord.workLocationNote);
        setBreakMinutes(String(res.todayRecord.breakMinutes));
        setDailySummary(res.todayRecord.dailySummary);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load attendance data.');
    } finally {
      setLoading(false);
    }
  }, [today, month]);

  useEffect(() => {
    void loadAttendance();
  }, [loadAttendance]);

  const handleClockIn = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.clockInAttendance({
        workDate: today,
        workMode,
        workLocationNote: locationNote,
      });
      setTodayRecord(res.record);
      showToast(a.toastClockedIn, 'success');
      await loadAttendance();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clock in.');
    } finally {
      setBusy(false);
    }
  };

  const handleClockOut = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.clockOutAttendance({
        workDate: today,
        breakMinutes: Number(breakMinutes || 0),
        dailySummary,
      });
      setTodayRecord(res.record);
      showToast(a.toastClockedOut, 'success');
      await loadAttendance();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clock out.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveToday = async () => {
    if (!todayRecord) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.updateTodayAttendance({
        workDate: today,
        workMode,
        workLocationNote: locationNote,
        breakMinutes: Number(breakMinutes || 0),
        dailySummary,
      });
      setTodayRecord(res.record);
      showToast(a.toastSaved, 'success');
      await loadAttendance();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update worklog.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddTodo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTodoTitle.trim()) return;
    setError(null);
    try {
      const res = await apiClient.createAttendanceTodo(today, newTodoTitle.trim());
      setTodayTodos((prev) => [...prev, res.todo]);
      setNewTodoTitle('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add to-do.');
    }
  };

  const handleToggleTodo = async (todo: AttendanceTodo) => {
    try {
      const res = await apiClient.updateAttendanceTodo(todo.id, { isDone: !todo.isDone });
      setTodayTodos((prev) => prev.map((item) => (item.id === todo.id ? res.todo : item)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update to-do.');
    }
  };

  const handleDeleteTodo = async (id: string) => {
    try {
      await apiClient.deleteAttendanceTodo(id);
      setTodayTodos((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete to-do.');
    }
  };

  const handleCarryOver = async () => {
    setError(null);
    try {
      const res = await apiClient.carryOverAttendanceTodos(today);
      setTodayTodos(res.todos);
      setPreviousUnfinishedCount(0);
      if (res.addedCount > 0) showToast(a.toastCarriedOver, 'info');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to carry over tasks.');
    }
  };

  const handleExportCsv = (records: AttendanceRecord[], prefix: string) => {
    const csv = exportAttendanceCsv(records);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `kcn-attendance-${prefix}-${month}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const monthSummary = useMemo(() => summarizeAttendanceMonth(myRecords), [myRecords]);
  const completedTodoCount = useMemo(() => todayTodos.filter((item) => item.isDone).length, [todayTodos]);

  const renderModeBadge = (mode: AttendanceWorkMode) => {
    if (mode === 'remote') return <Badge variant="accent">{a.modeRemote}</Badge>;
    if (mode === 'field') return <Badge variant="warn">{a.modeField}</Badge>;
    return <Badge variant="default">{a.modeOffice}</Badge>;
  };

  const renderStatusBadge = (record: AttendanceRecord | null) => {
    if (!record) return <Badge variant="default">{a.statusNotClockedIn}</Badge>;
    if (record.status === 'working') return <Badge variant="ok">{a.statusWorking}</Badge>;
    if (record.status === 'completed') return <Badge variant="accent">{a.statusCompleted}</Badge>;
    if (record.status === 'half_day') return <Badge variant="warn">{a.statusHalfDay}</Badge>;
    return <Badge variant="default">{a.statusLeave}</Badge>;
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={a.title}
        subtitle={a.subtitle}
        badge={renderStatusBadge(todayRecord)}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            {subTab === 'monthly' && (
              <Button
                variant="secondary"
                size="sm"
                disabled={myRecords.length === 0}
                onClick={() => handleExportCsv(myRecords, 'my')}
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                {a.exportCsvBtn}
              </Button>
            )}
            {subTab === 'team' && isTeamManager && (
              <Button
                variant="secondary"
                size="sm"
                disabled={teamMonthRecords.length === 0}
                onClick={() => handleExportCsv(teamMonthRecords, 'team')}
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                {a.exportCsvBtn}
              </Button>
            )}
          </div>
        }
      />

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-[var(--kcn-danger)]/40 bg-[var(--kcn-danger)]/10 px-4 py-3 text-sm text-[var(--kcn-danger)]"
        >
          {error}
        </div>
      )}

      {/* Sub-tabs + Month Selector */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-1">
          {(
            [
              { id: 'today', label: a.tabToday },
              { id: 'monthly', label: a.tabMonthly },
              { id: 'team', label: a.tabTeam },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors cursor-pointer ${
                subTab === tab.id
                  ? 'bg-[var(--kcn-accent-soft)] text-[var(--kcn-accent)] font-semibold'
                  : 'text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {subTab !== 'today' && (
          <div className="w-44">
            <Input
              type="month"
              aria-label={a.colDate}
              value={month}
              onChange={(e) => setMonth(e.target.value)}
            />
          </div>
        )}
      </div>

      {/* SUB-TAB 1: TODAY & DAILY TO-DO */}
      {subTab === 'today' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          {/* Left: Clock-In / Clock-Out & Remote Work Card */}
          <SectionCard className="lg:col-span-6">
            <div className="p-5 flex items-center justify-between gap-4">
              <div>
                <div className="font-mono text-xs text-[var(--kcn-text-muted)]">{today}</div>
                <div className="mt-1 font-mono text-3xl font-bold tabular-nums text-[var(--kcn-text)]">
                  {nowClock}
                </div>
              </div>
              <Clock className="w-8 h-8 text-[var(--kcn-accent)] opacity-80" aria-hidden="true" />
            </div>

            <div className="p-5 grid grid-cols-3 gap-3 text-center">
              <div className="rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface-alt)]/50 p-3">
                <div className="text-[11px] font-semibold text-[var(--kcn-text-muted)]">{a.clockInTime}</div>
                <div className="mt-1 font-mono text-base font-bold tabular-nums">
                  {formatClockTime(todayRecord?.clockInAt)}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface-alt)]/50 p-3">
                <div className="text-[11px] font-semibold text-[var(--kcn-text-muted)]">{a.clockOutTime}</div>
                <div className="mt-1 font-mono text-base font-bold tabular-nums">
                  {formatClockTime(todayRecord?.clockOutAt)}
                </div>
              </div>
              <div className="rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface-alt)]/50 p-3">
                <div className="text-[11px] font-semibold text-[var(--kcn-text-muted)]">{a.workedDuration}</div>
                <div className="mt-1 font-mono text-base font-bold tabular-nums text-[var(--kcn-accent)]">
                  {todayRecord?.workedMinutes ? formatWorkedDuration(todayRecord.workedMinutes) : '—'}
                </div>
              </div>
            </div>

            <div className="p-5 space-y-4">
              <div className="space-y-1.5">
                <span className="block text-sm font-semibold text-[var(--kcn-text)]">{a.fieldWorkMode}</span>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'office', label: a.modeOffice, icon: <Building2 className="w-4 h-4" /> },
                      { id: 'remote', label: a.modeRemote, icon: <Home className="w-4 h-4" /> },
                      { id: 'field', label: a.modeField, icon: <Briefcase className="w-4 h-4" /> },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setWorkMode(opt.id)}
                      className={`flex flex-col items-center justify-center gap-1.5 rounded-lg border px-2 py-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                        workMode === opt.id
                          ? 'border-[var(--kcn-accent)] bg-[var(--kcn-accent-soft)] text-[var(--kcn-accent)]'
                          : 'border-[var(--kcn-border)] bg-[var(--kcn-surface)] text-[var(--kcn-text-muted)] hover:bg-[var(--kcn-surface-alt)]'
                      }`}
                    >
                      <span aria-hidden="true">{opt.icon}</span>
                      <span>{opt.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <Input
                    label={a.fieldLocationNote}
                    placeholder={a.fieldLocationPlaceholder}
                    value={locationNote}
                    onChange={(e) => setLocationNote(e.target.value)}
                  />
                </div>
                <Input
                  label={a.fieldBreakMinutes}
                  type="number"
                  min="0"
                  max="480"
                  value={breakMinutes}
                  onChange={(e) => setBreakMinutes(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-semibold text-[var(--kcn-text)]">
                  {a.fieldDailySummary}
                </label>
                <textarea
                  rows={3}
                  placeholder={a.fieldDailySummaryPlaceholder}
                  value={dailySummary}
                  onChange={(e) => setDailySummary(e.target.value)}
                  className="w-full rounded-md border border-[var(--kcn-border)] bg-[var(--kcn-surface)] px-3 py-2 text-sm text-[var(--kcn-text)] placeholder-[var(--kcn-text-muted)] focus-visible:outline-2 focus-visible:outline-[var(--kcn-accent)]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {!todayRecord?.clockInAt ? (
                  <Button variant="primary" loading={busy} onClick={() => void handleClockIn()}>
                    <LogIn className="w-4 h-4" aria-hidden="true" />
                    {a.clockInBtn}
                  </Button>
                ) : (
                  <>
                    <Button variant="secondary" loading={busy} onClick={() => void handleSaveToday()}>
                      <Save className="w-4 h-4" aria-hidden="true" />
                      {a.saveTodayBtn}
                    </Button>
                    <Button variant="primary" loading={busy} onClick={() => void handleClockOut()}>
                      <LogOut className="w-4 h-4" aria-hidden="true" />
                      {a.clockOutBtn}
                    </Button>
                  </>
                )}
              </div>
            </div>
          </SectionCard>

          {/* Right: Today's To-Do Checklist */}
          <SectionCard className="lg:col-span-6">
            <div className="p-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold">{a.todosTitle}</h2>
                <Badge variant="accent">
                  {completedTodoCount} / {todayTodos.length}
                </Badge>
              </div>
              {previousUnfinishedCount > 0 && (
                <Button variant="secondary" size="sm" onClick={() => void handleCarryOver()}>
                  <History className="w-3.5 h-3.5" aria-hidden="true" />
                  {a.carryOverBtn} ({previousUnfinishedCount})
                </Button>
              )}
            </div>

            <form onSubmit={handleAddTodo} className="p-4 flex items-center gap-2">
              <input
                type="text"
                value={newTodoTitle}
                onChange={(e) => setNewTodoTitle(e.target.value)}
                placeholder={a.todoPlaceholder}
                className="flex-1 rounded-md border border-[var(--kcn-border)] bg-[var(--kcn-bg)] px-3 py-2 text-sm text-[var(--kcn-text)] placeholder-[var(--kcn-text-muted)] focus-visible:outline-2 focus-visible:outline-[var(--kcn-accent)]"
              />
              <Button type="submit" size="sm" disabled={!newTodoTitle.trim()}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                {a.addTodoBtn}
              </Button>
            </form>

            <div className="divide-y divide-[var(--kcn-border)]">
              {loading ? (
                <div className="p-8 text-center text-sm text-[var(--kcn-text-muted)]">
                  {t.common.loading}
                </div>
              ) : todayTodos.length === 0 ? (
                <div className="p-8 text-center text-sm text-[var(--kcn-text-muted)]">
                  {a.emptyTodos}
                </div>
              ) : (
                todayTodos.map((todo) => (
                  <div
                    key={todo.id}
                    className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[var(--kcn-surface-alt)]/40"
                  >
                    <button
                      type="button"
                      onClick={() => void handleToggleTodo(todo)}
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      {todo.isDone ? (
                        <CheckCircle2 className="w-5 h-5 shrink-0 text-[var(--kcn-ok)]" aria-hidden="true" />
                      ) : (
                        <Circle className="w-5 h-5 shrink-0 text-[var(--kcn-text-muted)]" aria-hidden="true" />
                      )}
                      <span
                        className={`text-sm break-words ${
                          todo.isDone ? 'line-through text-[var(--kcn-text-subtle)]' : 'text-[var(--kcn-text)]'
                        }`}
                      >
                        {todo.title}
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label="Delete"
                      onClick={() => void handleDeleteTodo(todo.id)}
                      className="p-1.5 rounded-md text-[var(--kcn-text-muted)] hover:text-[var(--kcn-danger)] cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </SectionCard>
        </div>
      )}

      {/* SUB-TAB 2: MY MONTHLY ATTENDANCE LOG */}
      {subTab === 'monthly' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-4">
              <div className="text-xs font-semibold text-[var(--kcn-text-muted)]">{a.summaryTotalDays}</div>
              <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums">{monthSummary.totalDays}</div>
            </div>
            <div className="rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-4">
              <div className="text-xs font-semibold text-[var(--kcn-text-muted)]">{a.summaryRemoteDays}</div>
              <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[var(--kcn-accent)]">
                {monthSummary.remoteDays}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-4">
              <div className="text-xs font-semibold text-[var(--kcn-text-muted)]">{a.summaryFieldDays}</div>
              <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[var(--kcn-warn)]">
                {monthSummary.fieldDays}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--kcn-border)] bg-[var(--kcn-surface)] p-4">
              <div className="text-xs font-semibold text-[var(--kcn-text-muted)]">{a.summaryTotalHours}</div>
              <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[var(--kcn-ok)]">
                {formatWorkedDuration(monthSummary.totalMinutes)}
              </div>
            </div>
          </div>

          <SectionCard>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[var(--kcn-surface-alt)] text-xs font-semibold text-[var(--kcn-text-muted)]">
                  <tr>
                    <th className="px-4 py-3 whitespace-nowrap">{a.colDate}</th>
                    <th className="px-4 py-3 whitespace-nowrap">{a.colMode}</th>
                    <th className="px-4 py-3 whitespace-nowrap">{a.colClockIn}</th>
                    <th className="px-4 py-3 whitespace-nowrap">{a.colClockOut}</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">{a.colWorked}</th>
                    <th className="px-4 py-3 whitespace-nowrap">{a.colStatus}</th>
                    <th className="px-4 py-3">{a.colSummary}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--kcn-border)]">
                  {myRecords.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-[var(--kcn-text-muted)]">
                        {a.emptyRecords}
                      </td>
                    </tr>
                  ) : (
                    myRecords.map((rec) => (
                      <tr key={rec.id} className="hover:bg-[var(--kcn-surface-alt)]/40">
                        <td className="px-4 py-3 font-mono text-xs tabular-nums whitespace-nowrap">{rec.workDate}</td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            {renderModeBadge(rec.workMode)}
                            {rec.workLocationNote && (
                              <span className="text-xs text-[var(--kcn-text-muted)]">{rec.workLocationNote}</span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs tabular-nums whitespace-nowrap">
                          {formatClockTime(rec.clockInAt)}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs tabular-nums whitespace-nowrap">
                          {formatClockTime(rec.clockOutAt)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums whitespace-nowrap">
                          {rec.workedMinutes ? formatWorkedDuration(rec.workedMinutes) : '—'}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">{renderStatusBadge(rec)}</td>
                        <td className="px-4 py-3 text-xs text-[var(--kcn-text-muted)] max-w-xs truncate">
                          {rec.dailySummary || '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </div>
      )}

      {/* SUB-TAB 3: TEAM STATUS BOARD */}
      {subTab === 'team' && (
        <div className="space-y-4">
          <SectionCard>
            <div className="p-4 flex items-center justify-between">
              <h2 className="text-base font-bold">{a.teamTodayTitle} ({today})</h2>
              <Badge variant="accent">{teamTodayRecords.length}</Badge>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[var(--kcn-surface-alt)] text-xs font-semibold text-[var(--kcn-text-muted)]">
                  <tr>
                    <th className="px-4 py-3">{a.colMember}</th>
                    <th className="px-4 py-3">{a.colGroup}</th>
                    <th className="px-4 py-3">{a.colMode}</th>
                    <th className="px-4 py-3">{a.colClockIn}</th>
                    <th className="px-4 py-3">{a.colClockOut}</th>
                    <th className="px-4 py-3">{a.colStatus}</th>
                    <th className="px-4 py-3">{a.colSummary}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--kcn-border)]">
                  {teamTodayRecords.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-[var(--kcn-text-muted)]">
                        {a.emptyRecords}
                      </td>
                    </tr>
                  ) : (
                    teamTodayRecords.map((rec) => (
                      <tr key={rec.id} className="hover:bg-[var(--kcn-surface-alt)]/40">
                        <td className="px-4 py-3 font-medium whitespace-nowrap">{rec.memberName}</td>
                        <td className="px-4 py-3 font-mono text-xs text-[var(--kcn-text-muted)]">{rec.groupCode}</td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            {renderModeBadge(rec.workMode)}
                            {rec.workLocationNote && (
                              <span className="text-xs text-[var(--kcn-text-muted)]">{rec.workLocationNote}</span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs tabular-nums whitespace-nowrap">
                          {formatClockTime(rec.clockInAt)}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs tabular-nums whitespace-nowrap">
                          {formatClockTime(rec.clockOutAt)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">{renderStatusBadge(rec)}</td>
                        <td className="px-4 py-3 text-xs text-[var(--kcn-text-muted)] max-w-xs truncate">
                          {rec.dailySummary || '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>

          {isTeamManager && (
            <SectionCard>
              <div className="p-4 flex items-center justify-between">
                <h2 className="text-base font-bold">{a.teamMonthTitle} ({month})</h2>
                <Badge variant="default">{teamMonthRecords.length}</Badge>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[var(--kcn-surface-alt)] text-xs font-semibold text-[var(--kcn-text-muted)]">
                    <tr>
                      <th className="px-4 py-3">{a.colDate}</th>
                      <th className="px-4 py-3">{a.colMember}</th>
                      <th className="px-4 py-3">{a.colGroup}</th>
                      <th className="px-4 py-3">{a.colMode}</th>
                      <th className="px-4 py-3">{a.colClockIn}</th>
                      <th className="px-4 py-3">{a.colClockOut}</th>
                      <th className="px-4 py-3 text-right">{a.colWorked}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--kcn-border)]">
                    {teamMonthRecords.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-10 text-center text-[var(--kcn-text-muted)]">
                          {a.emptyRecords}
                        </td>
                      </tr>
                    ) : (
                      teamMonthRecords.map((rec) => (
                        <tr key={rec.id} className="hover:bg-[var(--kcn-surface-alt)]/40">
                          <td className="px-4 py-3 font-mono text-xs tabular-nums">{rec.workDate}</td>
                          <td className="px-4 py-3 font-medium">{rec.memberName}</td>
                          <td className="px-4 py-3 font-mono text-xs text-[var(--kcn-text-muted)]">{rec.groupCode}</td>
                          <td className="px-4 py-3">{renderModeBadge(rec.workMode)}</td>
                          <td className="px-4 py-3 font-mono text-xs tabular-nums">{formatClockTime(rec.clockInAt)}</td>
                          <td className="px-4 py-3 font-mono text-xs tabular-nums">{formatClockTime(rec.clockOutAt)}</td>
                          <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums">
                            {rec.workedMinutes ? formatWorkedDuration(rec.workedMinutes) : '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          )}
        </div>
      )}
    </div>
  );
};
