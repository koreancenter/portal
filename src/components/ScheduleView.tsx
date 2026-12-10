import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock3,
  FileText,
  MapPin,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import type { TranslationDict } from '../i18n/translations';
import { apiClient } from '../lib/apiClient';
import { localDb } from '../lib/localDb';
import type {
  AuthUser,
  GroupMembership,
  Locale,
  MemberGroup,
  OfficialDocument,
  ScheduleEvent,
  ScheduleEventInput,
  ScheduleEventScope,
} from '../types';
import { canWriteGroup } from '../utils/groupPermissions';
import {
  addDays,
  dateKeyInTimezone,
  dateTimeLocalToUtc,
  dateTimeLocalValue,
  formatDateKey,
  getMonthGridDates,
  getScheduleQueryBounds,
  shiftMonth,
} from '../utils/schedule';
import { Badge, Button, Input, Modal, PageHeader, SectionCard, Select } from './ui';

interface ScheduleViewProps {
  t: TranslationDict;
  locale: Locale;
  currentUser: AuthUser;
  groups: MemberGroup[];
  groupMemberships: GroupMembership[];
  documents: OfficialDocument[];
}

interface EventForm {
  title: string;
  description: string;
  isAllDay: boolean;
  startAt: string;
  endAt: string;
  timezone: string;
  scope: ScheduleEventScope;
  groupIds: string[];
  documentIds: string[];
}

type ModalMode = 'closed' | 'detail' | 'create' | 'edit';
type ScheduleViewMode = 'month' | 'agenda';

const TIMEZONE_OPTIONS = [
  { value: 'Asia/Seoul', labelKey: 'timezoneKst' as const },
  { value: 'Asia/Makassar', labelKey: 'timezoneWita' as const },
  { value: 'Asia/Jakarta', labelKey: 'timezoneWib' as const },
];

function getLocale(locale: Locale): string {
  if (locale === 'ko') return 'ko-KR';
  return locale === 'id' ? 'id-ID' : 'en-US';
}

function formatDateOnly(value: string, locale: string): string {
  const date = new Date(`${value}T12:00:00.000Z`);
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(date);
}

function formatEventDateTime(value: string, locale: string, timeZone: string): string {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone,
  }).format(new Date(value));
}

function formatEventTime(value: string, locale: string, timeZone: string): string {
  return new Intl.DateTimeFormat(locale, {
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
    timeZone,
  }).format(new Date(value));
}

function makeDefaultForm(isAdmin: boolean): EventForm {
  const roundedNow = new Date(Math.ceil(Date.now() / 3_600_000) * 3_600_000);
  const roundedEnd = new Date(roundedNow.getTime() + 3_600_000);
  const timezone = 'Asia/Seoul';
  return {
    title: '',
    description: '',
    isAllDay: false,
    startAt: dateTimeLocalValue(roundedNow.toISOString(), timezone),
    endAt: dateTimeLocalValue(roundedEnd.toISOString(), timezone),
    timezone,
    scope: isAdmin ? 'org' : 'group',
    groupIds: [],
    documentIds: [],
  };
}

function eventCanBeManaged(
  event: ScheduleEvent,
  user: AuthUser,
  memberships: GroupMembership[]
): boolean {
  if (user.role === 'admin') return true;
  if (event.scope !== 'group' || event.groupIds.length === 0) return false;
  return event.groupIds.every((groupCode) => {
    const role = memberships.find((membership) => membership.groupCode === groupCode)?.groupRole;
    return role === 'group_admin' || (role === 'author' && event.createdBy === user.loginId);
  });
}

function eventOverlapsDate(event: ScheduleEvent, dateKey: string, userTimeZone: string): boolean {
  if (event.isAllDay) return event.startAt <= dateKey && event.endAt >= dateKey;
  const startKey = dateKeyInTimezone(event.startAt, userTimeZone);
  const endKey = dateKeyInTimezone(event.endAt, userTimeZone);
  return startKey <= dateKey && endKey >= dateKey;
}

function eventOverlapsMonth(event: ScheduleEvent, month: Date, userTimeZone: string): boolean {
  const monthStartKey = formatDateKey(new Date(month.getFullYear(), month.getMonth(), 1));
  const monthEndKey = formatDateKey(new Date(month.getFullYear(), month.getMonth() + 1, 0));
  if (event.isAllDay) return event.startAt <= monthEndKey && event.endAt >= monthStartKey;
  const startKey = dateKeyInTimezone(event.startAt, userTimeZone);
  const endKey = dateKeyInTimezone(event.endAt, userTimeZone);
  return startKey <= monthEndKey && endKey >= monthStartKey;
}

function eventGroupDate(
  event: ScheduleEvent,
  locale: string,
  month: Date,
  userTimeZone: string
): string {
  const key = event.isAllDay
    ? event.startAt
    : dateKeyInTimezone(event.startAt, userTimeZone);
  const monthStart = formatDateKey(new Date(month.getFullYear(), month.getMonth(), 1));
  const monthEnd = formatDateKey(new Date(month.getFullYear(), month.getMonth() + 1, 0));
  const displayKey = key < monthStart ? monthStart : key > monthEnd ? monthEnd : key;
  return formatDateOnly(displayKey, locale);
}

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export const ScheduleView: React.FC<ScheduleViewProps> = ({
  t,
  locale,
  currentUser,
  groups,
  groupMemberships,
  documents,
}) => {
  const dateLocale = useMemo(() => getLocale(locale), [locale]);
  const userTimeZone = useMemo(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Seoul',
    []
  );
  const [viewMonth, setViewMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDate, setSelectedDate] = useState(() => formatDateKey(new Date()));
  const [viewMode, setViewMode] = useState<ScheduleViewMode>('month');
  const [isNarrowScreen, setIsNarrowScreen] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches
  );
  const [events, setEvents] = useState<ScheduleEvent[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isOnline, setIsOnline] = useState(
    () => typeof navigator === 'undefined' || navigator.onLine
  );
  const [hasCachedEvents, setHasCachedEvents] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState('');
  const [modalMode, setModalMode] = useState<ModalMode>('closed');
  const [activeEvent, setActiveEvent] = useState<ScheduleEvent | null>(null);
  const [form, setForm] = useState<EventForm>(() => makeDefaultForm(currentUser.role === 'admin'));
  const [formError, setFormError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [documentsTouched, setDocumentsTouched] = useState(false);
  const [scopeFilter, setScopeFilter] = useState<'all' | ScheduleEventScope>('all');
  const [groupFilter, setGroupFilter] = useState('all');

  const bounds = useMemo(() => getScheduleQueryBounds(viewMonth), [viewMonth]);
  const rangeKey = `${bounds.from}..${bounds.to}`;
  const canCreate = currentUser.role === 'admin' ||
    groups.some((group) => canWriteGroup(currentUser, groupMemberships, group.code));
  const writableGroups = currentUser.role === 'admin'
    ? groups
    : groups.filter((group) => canWriteGroup(currentUser, groupMemberships, group.code));
  const monthLabel = new Intl.DateTimeFormat(dateLocale, {
    month: 'long',
    year: 'numeric',
  }).format(viewMonth);
  const weekdayLabels = Array.from({ length: 7 }, (_, index) =>
    new Intl.DateTimeFormat(dateLocale, { weekday: 'short' }).format(new Date(2023, 0, index + 1))
  );
  const monthGridDates = useMemo(() => getMonthGridDates(viewMonth), [viewMonth]);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 639px)');
    const updateNarrowScreen = () => setIsNarrowScreen(media.matches);
    updateNarrowScreen();
    media.addEventListener('change', updateNarrowScreen);
    return () => media.removeEventListener('change', updateNarrowScreen);
  }, []);

  useEffect(() => {
    if (isNarrowScreen) setViewMode('agenda');
  }, [isNarrowScreen]);

  useEffect(() => {
    const updateOnlineStatus = () => setIsOnline(navigator.onLine);
    window.addEventListener('online', updateOnlineStatus);
    window.addEventListener('offline', updateOnlineStatus);
    return () => {
      window.removeEventListener('online', updateOnlineStatus);
      window.removeEventListener('offline', updateOnlineStatus);
    };
  }, []);

  const refreshRange = useCallback(async () => {
    const result = await apiClient.listScheduleEvents(bounds.from, bounds.to);
    setEvents(result.events);
    setHasCachedEvents(false);
    setLoadError('');
    try {
      await localDb.saveScheduleEvents(rangeKey, result.events);
    } catch (error) {
      console.error('Failed to update the cached schedule range.', error);
    }
  }, [bounds.from, bounds.to, rangeKey]);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setLoadError('');
    setHasCachedEvents(false);
    const load = async () => {
      let foundCache = false;
      try {
        const cachedEvents = await localDb.getScheduleEvents(rangeKey);
        if (cachedEvents !== null) {
          foundCache = true;
          if (!cancelled) {
            setEvents(cachedEvents);
            setHasCachedEvents(true);
          }
        }
      } catch (error) {
        console.error('Failed to read the cached schedule range.', error);
      }

      if (!isOnline) {
        if (!foundCache && !cancelled) setEvents([]);
        if (!cancelled) setIsLoading(false);
        return;
      }

      try {
        const result = await apiClient.listScheduleEvents(bounds.from, bounds.to);
        if (!cancelled) {
          setEvents(result.events);
          setHasCachedEvents(false);
          setLoadError('');
        }
        try {
          await localDb.saveScheduleEvents(rangeKey, result.events);
        } catch (error) {
          console.error('Failed to update the cached schedule range.', error);
        }
      } catch (error) {
        console.error('Failed to load schedule events from the server.', error);
        if (!cancelled) setLoadError(t.schedule.loadError);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [bounds.from, bounds.to, isOnline, rangeKey, t.schedule.loadError]);

  const filteredEvents = useMemo(
    () => events
      .filter((event) => scopeFilter === 'all' || event.scope === scopeFilter)
      .filter((event) =>
        groupFilter === 'all' ||
        event.scope === 'org' ||
        event.groupIds.includes(groupFilter)
      )
      .filter((event) => eventOverlapsMonth(event, viewMonth, userTimeZone))
      .sort((left, right) => left.startAt.localeCompare(right.startAt)),
    [events, scopeFilter, groupFilter, viewMonth, userTimeZone]
  );
  const selectedDayEvents = useMemo(
    () => filteredEvents.filter((event) => eventOverlapsDate(event, selectedDate, userTimeZone)),
    [filteredEvents, selectedDate, userTimeZone]
  );
  const closeModal = () => {
    setModalMode('closed');
    setActiveEvent(null);
    setFormError('');
    setConfirmDelete(false);
  };

  const openCreateModal = () => {
    if (!isOnline) {
      setNotice(t.schedule.onlineOnly);
      return;
    }
    const initial = makeDefaultForm(currentUser.role === 'admin');
    setForm({
      ...initial,
      startAt: initial.isAllDay ? selectedDate : `${selectedDate}T09:00`,
      endAt: initial.isAllDay ? selectedDate : `${selectedDate}T10:00`,
    });
    setActiveEvent(null);
    setDocumentsTouched(false);
    setFormError('');
    setModalMode('create');
  };

  const beginEdit = (event: ScheduleEvent) => {
    if (!isOnline) {
      setNotice(t.schedule.onlineOnly);
      return;
    }
    setForm({
      title: event.title,
      description: event.description,
      isAllDay: event.isAllDay,
      startAt: event.isAllDay
        ? event.startAt
        : dateTimeLocalValue(event.startAt, event.timezone),
      endAt: event.isAllDay
        ? event.endAt
        : dateTimeLocalValue(event.endAt, event.timezone),
      timezone: event.timezone,
      scope: event.scope,
      groupIds: [...event.groupIds],
      documentIds: event.documents.map((document) => document.id),
    });
    setDocumentsTouched(false);
    setConfirmDelete(false);
    setFormError('');
    setModalMode('edit');
  };

  const submitEvent = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isOnline) {
      setNotice(t.schedule.onlineOnly);
      return;
    }
    const title = form.title.trim();
    if (!title) {
      setFormError(t.schedule.validationTitle);
      return;
    }
    if (!form.timezone || !TIMEZONE_OPTIONS.some((option) => option.value === form.timezone)) {
      setFormError(t.schedule.validationTimezone);
      return;
    }
    let startAt: string;
    let endAt: string;
    if (form.isAllDay) {
      if (!isValidDate(form.startAt) || !isValidDate(form.endAt) || form.endAt < form.startAt) {
        setFormError(t.schedule.validationDates);
        return;
      }
      startAt = form.startAt;
      endAt = form.endAt;
    } else {
      const startUtc = dateTimeLocalToUtc(form.startAt, form.timezone);
      const endUtc = dateTimeLocalToUtc(form.endAt, form.timezone);
      if (!startUtc || !endUtc || Date.parse(endUtc) <= Date.parse(startUtc)) {
        setFormError(t.schedule.validationDates);
        return;
      }
      startAt = startUtc;
      endAt = endUtc;
    }
    if (form.scope === 'group' && form.groupIds.length === 0) {
      setFormError(t.schedule.validationGroups);
      return;
    }

    const payload: ScheduleEventInput = {
      title,
      description: form.description.trim(),
      isAllDay: form.isAllDay,
      startAt,
      endAt,
      timezone: form.timezone,
      scope: form.scope,
      groupIds: form.scope === 'group' ? form.groupIds : [],
      ...(modalMode === 'create' || documentsTouched
        ? { documentIds: form.documentIds }
        : {}),
    };

    setIsSaving(true);
    setFormError('');
    try {
      if (modalMode === 'edit' && activeEvent) {
        const result = await apiClient.updateScheduleEvent(activeEvent.id, payload);
        setEvents((current) => current.map((item) =>
          item.id === result.event.id ? result.event : item
        ));
      } else {
        const result = await apiClient.createScheduleEvent(payload);
        setEvents((current) => [...current, result.event]);
      }
      closeModal();
      setNotice(t.schedule.saveSuccess);
      try {
        await refreshRange();
      } catch (error) {
        console.error('Schedule event was saved, but the range refresh failed.', error);
        setLoadError(t.schedule.loadError);
      }
    } catch (error) {
      console.error('Failed to save a schedule event.', error);
      setFormError(t.schedule.saveError);
    } finally {
      setIsSaving(false);
    }
  };

  const deleteEvent = async () => {
    if (!activeEvent) return;
    if (!isOnline) {
      setNotice(t.schedule.onlineOnly);
      return;
    }
    setIsDeleting(true);
    try {
      await apiClient.deleteScheduleEvent(activeEvent.id);
      setEvents((current) => current.filter((event) => event.id !== activeEvent.id));
      closeModal();
      setNotice(t.schedule.deleteSuccess);
      try {
        await refreshRange();
      } catch (error) {
        console.error('Schedule event was deleted, but the range refresh failed.', error);
        setLoadError(t.schedule.loadError);
      }
    } catch (error) {
      console.error('Failed to delete a schedule event.', error);
      setNotice(t.schedule.deleteError);
    } finally {
      setIsDeleting(false);
    }
  };

  const retryLoad = async () => {
    setIsLoading(true);
    try {
      await refreshRange();
    } catch (error) {
      console.error('Failed to retry loading schedule events.', error);
      setLoadError(t.schedule.loadError);
    } finally {
      setIsLoading(false);
    }
  };

  const groupName = (code: string) => groups.find((group) => group.code === code)?.name ?? code;
  const selectedEventCanBeManaged = activeEvent
    ? eventCanBeManaged(activeEvent, currentUser, groupMemberships)
    : false;
  const modalTitle = modalMode === 'create'
    ? t.schedule.newEvent
    : modalMode === 'edit'
      ? t.schedule.editEvent
      : modalMode === 'detail'
        ? t.schedule.eventDetails
        : '';
  const isFormOpen = modalMode === 'create' || modalMode === 'edit';
  const modalFooter = isFormOpen ? (
    <div className="flex items-center justify-end gap-2">
      <Button variant="ghost" size="md" type="button" onClick={closeModal}>
        {t.schedule.cancel}
      </Button>
      <Button variant="primary" size="md" type="submit" form="schedule-event-form" loading={isSaving}>
        {t.schedule.saveEvent}
      </Button>
    </div>
  ) : modalMode === 'detail' && activeEvent ? (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {selectedEventCanBeManaged && (
        <>
          <Button
            variant="danger"
            size="md"
            type="button"
            onClick={() => setConfirmDelete(true)}
            disabled={isDeleting}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            {t.schedule.deleteEvent}
          </Button>
          <Button
            variant="secondary"
            size="md"
            type="button"
            onClick={() => beginEdit(activeEvent)}
          >
            <Pencil className="h-4 w-4" aria-hidden="true" />
            {t.schedule.editEvent}
          </Button>
        </>
      )}
      <Button variant="ghost" size="md" type="button" onClick={closeModal}>
        {t.common.close}
      </Button>
    </div>
  ) : null;

  const renderEventRow = (event: ScheduleEvent) => (
    <Button
      key={event.id}
      variant="ghost"
      size="md"
      type="button"
      onClick={() => {
        setActiveEvent(event);
        setConfirmDelete(false);
        setModalMode('detail');
      }}
      className="!h-auto !w-full !justify-start !rounded-none !px-4 !py-3 !text-left !whitespace-normal"
    >
      <span className="grid w-full grid-cols-[auto_1fr] items-start gap-3 text-left sm:grid-cols-[7rem_1fr]">
        <span className="pt-0.5 text-xs font-medium text-[var(--kcn-text-muted)]">
          {event.isAllDay
            ? t.schedule.allDayLabel
            : `${formatEventTime(event.startAt, dateLocale, event.timezone)}–${formatEventTime(event.endAt, dateLocale, event.timezone)}`}
        </span>
        <span className="min-w-0 space-y-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-[var(--kcn-text)]">{event.title}</span>
            <Badge variant={event.scope === 'org' ? 'accent' : 'default'}>
              {event.scope === 'org' ? t.schedule.organizationScope : t.schedule.groupScope}
            </Badge>
            {event.groupIds.map((code) => (
              <Badge key={code} variant="default">{groupName(code)}</Badge>
            ))}
          </span>
          {event.description && (
            <span className="block truncate text-sm font-normal text-[var(--kcn-text-muted)]">
              {event.description}
            </span>
          )}
          {event.documents.length > 0 && (
            <span className="flex items-center gap-1 text-xs font-normal text-[var(--kcn-text-muted)]">
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              {t.schedule.linkedDocuments} · {event.documents.length}
            </span>
          )}
        </span>
      </span>
    </Button>
  );

  const renderAgenda = (agendaEvents: ScheduleEvent[], emptyText: string) => {
    if (agendaEvents.length === 0) {
      return (
        <SectionCard>
          <div className="px-4 py-8 text-center text-sm text-[var(--kcn-text-muted)]">
            {emptyText}
          </div>
        </SectionCard>
      );
    }
    const agendaGroups = new Map<string, ScheduleEvent[]>();
    for (const event of agendaEvents) {
      const dateLabel = eventGroupDate(event, dateLocale, viewMonth, userTimeZone);
      agendaGroups.set(dateLabel, [...(agendaGroups.get(dateLabel) ?? []), event]);
    }
    return (
      <SectionCard>
        {Array.from(agendaGroups.entries()).flatMap(([dateLabel, dayEvents]) => [
          <div key={`date-${dateLabel}`} className="bg-[var(--kcn-surface-alt)] px-4 py-2.5">
            <h2 className="text-sm font-semibold text-[var(--kcn-text)]">{dateLabel}</h2>
          </div>,
          ...dayEvents.map(renderEventRow),
        ])}
      </SectionCard>
    );
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={t.schedule.title}
        badge={<Badge variant="accent">{filteredEvents.length}</Badge>}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              variant={viewMode === 'month' ? 'secondary' : 'ghost'}
              size="md"
              type="button"
              aria-pressed={viewMode === 'month'}
              disabled={isNarrowScreen}
              title={isNarrowScreen ? t.schedule.agendaOnlyMobile : undefined}
              onClick={() => setViewMode(isNarrowScreen ? 'agenda' : 'month')}
            >
              {t.schedule.monthView}
            </Button>
            <Button
              variant={viewMode === 'agenda' ? 'secondary' : 'ghost'}
              size="md"
              type="button"
              aria-pressed={viewMode === 'agenda'}
              onClick={() => setViewMode('agenda')}
            >
              {t.schedule.agendaView}
            </Button>
            {canCreate && (
              <Button variant="primary" size="md" type="button" onClick={openCreateModal}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                {t.schedule.newEvent}
              </Button>
            )}
          </div>
        }
      />

      {!isOnline && (
        <div className="rounded-md border border-[var(--kcn-warn)]/30 bg-[var(--kcn-warn)]/10 px-4 py-3 text-sm text-[var(--kcn-warn)]">
          {t.schedule.offlineNotice}
        </div>
      )}
      {notice && (
        <div className="rounded-md border border-[var(--kcn-border)] bg-[var(--kcn-surface)] px-4 py-3 text-sm text-[var(--kcn-text-muted)]">
          {notice}
        </div>
      )}
      {loadError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[var(--kcn-danger)]/30 bg-[var(--kcn-danger)]/10 px-4 py-3 text-sm text-[var(--kcn-danger)]">
          <p>
            {loadError}
            {hasCachedEvents && <span className="ml-1">{t.schedule.cachedEventsNotice}</span>}
          </p>
          <Button variant="secondary" size="sm" type="button" loading={isLoading} onClick={retryLoad}>
            {t.schedule.retry}
          </Button>
        </div>
      )}

      <div className="flex flex-col gap-3 border-b border-[var(--kcn-border)] pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" type="button" onClick={() => {
            const previous = shiftMonth(viewMonth, -1);
            setViewMonth(previous);
            setSelectedDate(formatDateKey(new Date(previous.getFullYear(), previous.getMonth(), 1)));
          }}>
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            {t.schedule.previous}
          </Button>
          <Button variant="secondary" size="sm" type="button" onClick={() => {
            const today = new Date();
            setViewMonth(new Date(today.getFullYear(), today.getMonth(), 1));
            setSelectedDate(formatDateKey(today));
          }}>
            {t.schedule.today}
          </Button>
          <Button variant="secondary" size="sm" type="button" onClick={() => {
            const next = shiftMonth(viewMonth, 1);
            setViewMonth(next);
            setSelectedDate(formatDateKey(new Date(next.getFullYear(), next.getMonth(), 1)));
          }}>
            {t.schedule.next}
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Button>
          <h2 className="ml-1 text-base font-semibold text-[var(--kcn-text)]">{monthLabel}</h2>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
          <Select
            id="schedule-scope-filter"
            label={t.schedule.scopeFilter}
            value={scopeFilter}
            onChange={(event) => setScopeFilter(event.target.value as 'all' | ScheduleEventScope)}
            className="py-1.5"
            options={[
              { value: 'all', label: t.schedule.allScopes },
              { value: 'org', label: t.schedule.organizationScope },
              { value: 'group', label: t.schedule.groupScope },
            ]}
          />
          <Select
            id="schedule-group-filter"
            label={t.schedule.groupFilter}
            value={groupFilter}
            onChange={(event) => setGroupFilter(event.target.value)}
            className="py-1.5"
            options={[
              { value: 'all', label: t.schedule.allGroups },
              ...groups.map((group) => ({ value: group.code, label: group.name })),
            ]}
          />
        </div>
      </div>

      {isLoading && events.length === 0 ? (
        <div className="py-8 text-center text-sm text-[var(--kcn-text-muted)]">{t.common.loading}</div>
      ) : viewMode === 'month' && !isNarrowScreen ? (
        <div className="space-y-4">
          <div className="grid grid-cols-7 border-l border-t border-[var(--kcn-border)]">
            {weekdayLabels.map((weekday, index) => (
              <div
                key={`${weekday}-${index}`}
                className="border-b border-r border-[var(--kcn-border)] bg-[var(--kcn-surface-alt)] px-2 py-2 text-center text-xs font-semibold text-[var(--kcn-text-muted)]"
              >
                {weekday}
              </div>
            ))}
            {monthGridDates.map((date) => {
              const dateKey = formatDateKey(date);
              const inCurrentMonth = date.getMonth() === viewMonth.getMonth();
              const isSelected = dateKey === selectedDate;
              const isToday = dateKey === formatDateKey(new Date());
              const dayEvents = filteredEvents.filter((event) =>
                eventOverlapsDate(event, dateKey, userTimeZone)
              );
              return (
                <Button
                  key={dateKey}
                  variant="ghost"
                  size="sm"
                  type="button"
                  aria-pressed={isSelected}
                  aria-label={`${new Intl.DateTimeFormat(dateLocale, { dateStyle: 'full' }).format(date)}${dayEvents.length ? `, ${dayEvents.length} ${t.schedule.eventCountLabel}` : ''}`}
                  onClick={() => setSelectedDate(dateKey)}
                  className={`!h-24 !min-h-24 !w-full !justify-start !rounded-none !px-2 !py-2 !text-left !whitespace-normal !border-b !border-r !border-[var(--kcn-border)] !flex-col !items-stretch ${
                    isSelected
                      ? '!bg-[var(--kcn-accent-soft)] !text-[var(--kcn-accent)]'
                      : inCurrentMonth
                        ? '!bg-[var(--kcn-surface)]'
                        : '!bg-[var(--kcn-bg)] !text-[var(--kcn-text-subtle)]'
                  }`}
                >
                  <span className={`mb-1 flex items-center justify-between text-xs ${isToday ? 'font-bold text-[var(--kcn-accent)]' : ''}`}>
                    {date.getDate()}
                    {dayEvents.length > 0 && <span className="text-[10px]">{dayEvents.length}</span>}
                  </span>
                  <span className="w-full space-y-1 overflow-hidden">
                    {dayEvents.slice(0, 2).map((event) => (
                      <span key={event.id} className="block truncate text-[10px] font-medium">
                        {event.title}
                      </span>
                    ))}
                    {dayEvents.length > 2 && (
                      <span className="block text-[10px] text-[var(--kcn-text-muted)]">
                        +{dayEvents.length - 2}
                      </span>
                    )}
                  </span>
                </Button>
              );
            })}
          </div>
          <div className="space-y-2">
            <h2 className="text-base font-semibold text-[var(--kcn-text)]">
              {formatDateOnly(selectedDate, dateLocale)}
            </h2>
            {renderAgenda(selectedDayEvents, t.schedule.emptyDay)}
          </div>
        </div>
      ) : (
        renderAgenda(filteredEvents, t.schedule.emptyAgenda)
      )}

      {events.length === 0 && !isLoading && !loadError && isOnline && (
        <div className="sr-only">{t.schedule.emptyMonth}</div>
      )}

      <Modal
        isOpen={modalMode !== 'closed'}
        size="lg"
        title={modalTitle}
        titleId="schedule-event-modal-title"
        closeLabel={t.common.close}
        closeDisabled={isSaving || isDeleting}
        onClose={closeModal}
        footer={modalFooter}
      >
        {modalMode === 'detail' && activeEvent && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={activeEvent.scope === 'org' ? 'accent' : 'default'}>
                {activeEvent.scope === 'org' ? t.schedule.organizationScope : t.schedule.groupScope}
              </Badge>
              {activeEvent.groupIds.map((code) => (
                <Badge key={code} variant="default">{groupName(code)}</Badge>
              ))}
            </div>
            <p className="text-sm leading-relaxed text-[var(--kcn-text)]">
              {activeEvent.description || t.schedule.noDescription}
            </p>
            <div className="space-y-2 text-sm text-[var(--kcn-text-muted)]">
              <p className="flex items-center gap-2">
                {activeEvent.isAllDay ? (
                  <CalendarDays className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Clock3 className="h-4 w-4" aria-hidden="true" />
                )}
                {activeEvent.isAllDay
                  ? `${formatDateOnly(activeEvent.startAt, dateLocale)} – ${formatDateOnly(activeEvent.endAt, dateLocale)} · ${t.schedule.allDayLabel}`
                  : `${formatEventDateTime(activeEvent.startAt, dateLocale, activeEvent.timezone)} – ${formatEventDateTime(activeEvent.endAt, dateLocale, activeEvent.timezone)}`}
              </p>
              <p className="flex items-center gap-2">
                <MapPin className="h-4 w-4" aria-hidden="true" />
                {activeEvent.timezone}
              </p>
            </div>
            {activeEvent.documents.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-[var(--kcn-text)]">{t.schedule.linkedDocuments}</h3>
                <div className="divide-y divide-[var(--kcn-border)] border-y border-[var(--kcn-border)]">
                  {activeEvent.documents.map((document) => (
                    <div key={document.id} className="flex items-start gap-2 py-2 text-sm">
                      <FileText className="mt-0.5 h-4 w-4 shrink-0 text-[var(--kcn-text-muted)]" aria-hidden="true" />
                      <span className="text-[var(--kcn-text)]">
                        <span className="font-medium">{document.title}</span>
                        <span className="ml-2 text-xs text-[var(--kcn-text-muted)]">{document.docNumber}</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {confirmDelete && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--kcn-border)] pt-3">
                <p className="text-sm text-[var(--kcn-danger)]">{t.schedule.confirmDelete}</p>
                <div className="flex items-center gap-2">
                  <Button variant="ghost" size="md" type="button" onClick={() => setConfirmDelete(false)}>
                    {t.schedule.cancel}
                  </Button>
                  <Button variant="danger" size="md" type="button" loading={isDeleting} onClick={deleteEvent}>
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    {t.schedule.deleteConfirm}
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        {isFormOpen && (
          <form id="schedule-event-form" onSubmit={submitEvent} className="space-y-4">
            {formError && (
              <p role="alert" className="text-sm text-[var(--kcn-danger)]">{formError}</p>
            )}
            <Input
              id="schedule-event-title"
              label={t.schedule.titleLabel}
              helperText={t.schedule.titleHint}
              value={form.title}
              maxLength={160}
              required
              onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
            />
            <Input
              id="schedule-event-description"
              label={t.schedule.descriptionLabel}
              helperText={t.schedule.descriptionHint}
              value={form.description}
              maxLength={10_000}
              onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
            />
            <Input
              id="schedule-event-all-day"
              type="checkbox"
              label={t.schedule.allDayLabel}
              checked={form.isAllDay}
              className="!h-4 !w-4 !p-0 accent-[var(--kcn-accent)]"
              containerClassName="flex items-center gap-2 space-y-0"
              onChange={(event) => {
                const checked = event.target.checked;
                setForm((current) => {
                  if (checked) {
                    return {
                      ...current,
                      isAllDay: true,
                      startAt: current.startAt.slice(0, 10),
                      endAt: current.endAt.slice(0, 10),
                    };
                  }
                  const startDate = current.startAt.slice(0, 10);
                  const endDate = current.endAt.slice(0, 10);
                  return {
                    ...current,
                    isAllDay: false,
                    startAt: `${startDate}T09:00`,
                    endAt: `${endDate}T10:00`,
                  };
                });
              }}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                id="schedule-event-start"
                label={t.schedule.startLabel}
                helperText={t.schedule.startHint}
                type={form.isAllDay ? 'date' : 'datetime-local'}
                value={form.startAt}
                required
                onChange={(event) => setForm((current) => ({ ...current, startAt: event.target.value }))}
              />
              <Input
                id="schedule-event-end"
                label={t.schedule.endLabel}
                helperText={t.schedule.endHint}
                type={form.isAllDay ? 'date' : 'datetime-local'}
                value={form.endAt}
                required
                onChange={(event) => setForm((current) => ({ ...current, endAt: event.target.value }))}
              />
            </div>
            <Select
              id="schedule-event-timezone"
              label={t.schedule.timezoneLabel}
              helperText={t.schedule.timezoneHint}
              value={form.timezone}
              onChange={(event) => setForm((current) => ({ ...current, timezone: event.target.value }))}
              options={TIMEZONE_OPTIONS.map((option) => ({
                value: option.value,
                label: t.schedule[option.labelKey],
              }))}
            />
            {currentUser.role === 'admin' && (
              <Select
                id="schedule-event-scope"
                label={t.schedule.scopeFilter}
                helperText={t.schedule.scopeHint}
                value={form.scope}
                onChange={(event) => {
                  const scope = event.target.value as ScheduleEventScope;
                  setForm((current) => ({
                    ...current,
                    scope,
                    groupIds: scope === 'org' ? [] : current.groupIds,
                  }));
                }}
                options={[
                  { value: 'org', label: t.schedule.organizationScope },
                  { value: 'group', label: t.schedule.groupScope },
                ]}
              />
            )}
            {form.scope === 'group' && (
              <Select
                id="schedule-event-groups"
                label={t.schedule.groupLabel}
                helperText={t.schedule.groupHint}
                multiple
                size={Math.min(Math.max(writableGroups.length, 2), 5)}
                value={form.groupIds}
                onChange={(event) => setForm((current) => ({
                  ...current,
                  groupIds: Array.from(event.target.selectedOptions, (option) => option.value),
                }))}
              >
                {writableGroups.map((group) => (
                  <option key={group.code} value={group.code}>{group.name}</option>
                ))}
              </Select>
            )}
            <Select
              id="schedule-event-documents"
              label={t.schedule.documentLabel}
              helperText={t.schedule.documentHint}
              multiple
              size={Math.min(Math.max(documents.length, 2), 5)}
              value={form.documentIds}
              onChange={(event) => {
                setDocumentsTouched(true);
                setForm((current) => ({
                  ...current,
                  documentIds: Array.from(event.target.selectedOptions, (option) => option.value),
                }));
              }}
            >
              {documents.map((document) => (
                <option key={document.id} value={document.id}>
                  {document.docNumber} · {document.title}
                </option>
              ))}
            </Select>
          </form>
        )}
      </Modal>
    </div>
  );
};
