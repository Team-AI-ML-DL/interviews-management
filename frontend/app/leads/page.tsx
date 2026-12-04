"use client";

import {
  useEffect,
  useState,
  useCallback,
  useMemo,
  useRef,
  memo,
  ChangeEvent,
} from "react";
import Link from "next/link";
import {
  Plus,
  Search,
  RotateCcw,
  Ban,
  ExternalLink,
  Eye,
  Pencil,
  Trash2,
  Check,
  SlidersHorizontal,
  ChevronDown,
  X,
  Sparkles,
  Loader2,
} from "lucide-react";
import {
  leadsService,
  companiesService,
  profilesService,
  businessDevelopersService,
  interviewsService,
  candidatesService,
  authService,
  jobRolesService,
} from "@/lib/services";
import type {
  LeadListItem,
  LeadCreate,
  LeadListStats,
  LeadListSort,
  Company,
  ResumeProfile,
  BusinessDeveloper,
  Candidate,
  JobRole,
} from "@/lib/types";
import DeleteConfirmModal from "@/components/DeleteConfirmModal";
import CompanyCombobox, {
  CompanyComboboxHandle,
} from "@/components/CompanyCombobox";
import RoleCombobox from "@/components/RoleCombobox";
import SearchableSelect from "@/components/SearchableSelect";
import {
  PageLoader,
  ErrorState,
  PageHeader,
  EmptyState,
} from "@/components/PageStates";
import StatsCard, { StatsGrid } from "@/components/StatsCard";
import DateRangeFilter from "@/components/DateRangeFilter";
import Modal, {
  FormField,
  inputClass,
  selectClass,
  textareaClass,
  buttonPrimary,
  buttonSecondary,
} from "@/components/Modal";
import {
  formatDate,
  getLeadOutcomeBadgeStyle,
  getLeadOutcomeSelectShellClass,
  getLeadOutcomeEmoji,
} from "@/lib/utils";
import { LEAD_STAT_CARD_GRADIENT } from "@/lib/constants";
import { getUserRole } from "@/lib/auth";
import CandidateFilterMenu from "@/components/CandidateFilterMenu";
import EditableCandidateCell from "@/components/EditableCandidateCell";
import EditableProfileCell from "@/components/EditableProfileCell";
import BdAvatar from "@/components/BdAvatar";
import { useDepartmentContext } from "@/lib/DepartmentContext";
import { useVoiceContext, useVoiceCommand } from "react-voice-action-router";

/** Same choices as the interview form's Round picker. */
const LEAD_ROUND_OPTIONS = ["Recruiter's Call", "Phone Screen", "1st", "2nd", "3rd", "4th", "5th", "6th", "Final"];

const SORT_OPTIONS: { value: LeadListSort; label: string }[] = [
  { value: "last_activity_desc", label: "Activity · newest" },
  { value: "last_activity_asc", label: "Activity · oldest" },
  { value: "company_asc", label: "Company A–Z" },
  { value: "company_desc", label: "Company Z–A" },
];

const PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 300;

function LeadOutcomeBadge({
  outcome,
  label,
  closedSubStatus,
}: {
  outcome: string;
  label: string;
  closedSubStatus?: string | null;
}) {
  const s = getLeadOutcomeBadgeStyle(outcome, closedSubStatus);
  const sub = (closedSubStatus || "").toLowerCase();
  const displayLabel = outcome === "closed" && sub
    ? `${label} · ${sub === "lost" ? "Lost" : "Active"}`
    : label;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${s.bg} ${s.text}`}
    >
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${s.dot}`} />
      <span aria-hidden="true">{getLeadOutcomeEmoji(outcome, closedSubStatus)}</span>
      {displayLabel}
    </span>
  );
}

/** Local input state + debounce so the parent does not re-render on every keystroke. */
const LeadsSearchField = memo(function LeadsSearchField({
  onDebouncedChange,
  resetKey,
}: {
  onDebouncedChange: (q: string) => void;
  resetKey: number;
}) {
  const [value, setValue] = useState("");
  useEffect(() => {
    setValue("");
  }, [resetKey]);
  useEffect(() => {
    const t = setTimeout(() => onDebouncedChange(value), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [value, onDebouncedChange]);
  return (
    <div className="relative flex-1 min-w-0 min-[900px]:min-w-[220px]">
      <Search
        size={14}
        className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
      />
      <input
        type="text"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Search company, candidate, role, BD, status…"
        className="w-full rounded-lg border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.04] py-1.5 pl-8 pr-7 text-xs text-slate-900 dark:text-white placeholder:text-slate-400"
        autoComplete="off"
      />
      {value && (
        <button
          type="button"
          onClick={() => setValue("")}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300"
          aria-label="Clear search"
        >
          <X size={13} />
        </button>
      )}
    </div>
  );
});

const EMPTY_STATS: LeadListStats = {
  total_leads: 0,
  in_pipeline: 0,
  active: 0,
  converted: 0,
  terminal: 0,
  other: 0,
  rejected: 0,
  dropped: 0,
  on_hold: 0,
  closed: 0,
  closed_won: 0,
  closed_lost: 0,
  dead: 0,
};

/** Same slugs as PATCH /interviews/thread/:id/lead (lead_thread_utils.ALLOWED_LEAD_OUTCOMES). */
const LEAD_OUTCOME_OPTIONS: { value: string; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "on_hold", label: "On Hold" },
  { value: "unresponsive", label: "Unresponsive" },
  { value: "dropped", label: "Dropped" },
  { value: "dead", label: "Dead" },
  { value: "rejected", label: "Rejected" },
  { value: "closed", label: "Closed" },
];

export default function LeadsPage() {
  const [leads, setLeads] = useState<LeadListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [stats, setStats] = useState<LeadListStats | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [profiles, setProfiles] = useState<ResumeProfile[]>([]);
  const [businessDevs, setBusinessDevs] = useState<BusinessDeveloper[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [jobRoles, setJobRoles] = useState<JobRole[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [searchResetKey, setSearchResetKey] = useState(0);
  /** After the first fetch finishes, never swap the whole page for `PageLoader` on refetch. */
  const initialFetchDone = useRef(false);
  const isFirstDebouncedPageEffect = useRef(true);
  const comboboxRef = useRef<CompanyComboboxHandle>(null);
  const [bdFilter, setBdFilter] = useState<string>("all");
  const [profileFilter, setProfileFilter] = useState<string>("all");
  const [candidateFilter, setCandidateFilter] = useState<string[]>([]);
  const [outcomeFilter, setOutcomeFilter] = useState<string>("all");
  const [convertedFilter, setConvertedFilter] = useState<string>("all");
  const [sortFilter, setSortFilter] =
    useState<LeadListSort>("last_activity_desc");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [showExtraFilters, setShowExtraFilters] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<"create" | "edit">("create");
  const [editingThreadId, setEditingThreadId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // "Paste lead message" → AI fills the form; the first interview's details ride along on create.
  const [leadMessage, setLeadMessage] = useState("");
  const [parsingMessage, setParsingMessage] = useState(false);
  const [parseNotes, setParseNotes] = useState<{ ok: string[]; warn: string[] } | null>(null);
  const [firstInterview, setFirstInterview] = useState<{
    round: string;
    interviewer: string;
    interview_date: string;
    time_est: string;
  } | null>(null);
  const [form, setForm] = useState<LeadCreate>({
    company_id: "",
    resume_profile_id: "",
    role: "",
    salary_range: "",
    bd_id: "",
    candidate_id: "",
    notes: "",
    bd_notes: "",
    arrived_on: "",
    is_converted_override: null,
  });

  const role = getUserRole();
  const { departmentId } = useDepartmentContext();
  const isSuperAdmin = role === "superadmin";
  const isTeamMember = role === "team-member";
  const isBD = role === "bd";
  const isDeptLead = role === "dept-lead";
  const isBdTeamLead = role === "bd-team-lead";
  /** Candidate row linked to the logged-in team member (null for other roles). */
  const [meCandidateId, setMeCandidateId] = useState<string | null>(null);
  const [meCandidateName, setMeCandidateName] = useState<string | null>(null);
  /** BD entity linked to the logged-in BD user (null for other roles or unlinked BDs). */
  const [meBdEntityId, setMeBdEntityId] = useState<string | null>(null);
  /** Create / edit / delete leads — superadmin, team member, BD, dept lead, BD team lead, and tech stack manager (scoped to their departments). Manager: read-only. */
  const canMutateLeads =
    role === "superadmin" ||
    role === "team-member" ||
    role === "bd" ||
    role === "dept-lead" ||
    role === "bd-team-lead" ||
    role === "tech-stack-manager";
  const canEditLeadStatus = canMutateLeads;
  const [savingLeadThreadId, setSavingLeadThreadId] = useState<string | null>(
    null,
  );
  const [detailLead, setDetailLead] = useState<LeadListItem | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [deleteLead, setDeleteLead] = useState<LeadListItem | null>(null);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);
  const [statsExpanded, setStatsExpanded] = useState(false);
  useEffect(() => {
    if (isFirstDebouncedPageEffect.current) {
      isFirstDebouncedPageEffect.current = false;
      return;
    }
    setPage(1);
  }, [debouncedSearch]);

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const [leadPage, cos, profs, bds, cands, roles] = await Promise.all([
        leadsService.list({
          page,
          page_size: PAGE_SIZE,
          search: debouncedSearch.trim() || undefined,
          bd_id: bdFilter !== "all" ? bdFilter : undefined,
          resume_profile_id:
            profileFilter !== "all" ? profileFilter : undefined,
          candidate_ids: candidateFilter.length > 0 ? candidateFilter : undefined,
          outcome: outcomeFilter !== "all" ? outcomeFilter : undefined,
          is_converted: convertedFilter === "all" ? undefined : convertedFilter === "true",
          sort: sortFilter,
          department_id: departmentId ?? undefined,
          date_from: dateFrom || undefined,
          date_to: dateTo || undefined,
        }),
        companiesService.list(),
        profilesService.list({ department_id: departmentId }),
        businessDevelopersService.list(),
        candidatesService.list({ department_id: departmentId }),
        jobRolesService.list(),
      ]);
      setLeads(leadPage.items);
      setTotal(leadPage.total);
      setStats(leadPage.stats);
      setCompanies(cos);
      setProfiles(profs);
      setBusinessDevs(bds);
      setCandidates(cands);
      setJobRoles(roles);

      // Deep-link: open detail modal for a specific lead via ?thread_id=
      if (!initialFetchDone.current && typeof window !== "undefined") {
        const params = new URLSearchParams(window.location.search);
        const targetThreadId = params.get("thread_id");
        if (targetThreadId) {
          window.history.replaceState({}, "", "/leads");
          try {
            const targetLead = await leadsService.get(targetThreadId);
            setDetailLead(targetLead);
          } catch {}
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load leads");
    } finally {
      setLoading(false);
      initialFetchDone.current = true;
    }
  }, [
    departmentId,
    debouncedSearch,
    bdFilter,
    profileFilter,
    candidateFilter,
    outcomeFilter,
    convertedFilter,
    sortFilter,
    dateFrom,
    dateTo,
    page,
  ]);

  // Department scope changed — previously selected candidates may no longer apply.
  useEffect(() => {
    setCandidateFilter([]);
  }, [departmentId]);

  const voiceCtx = useVoiceContext();

  useVoiceCommand({
    id: "ai_filter_leads",
    phrase: "filter leads",
    description: "Applies multiple filters at once using AI parameter extraction. Use when the user says 'filter leads by [candidate/bd/status/profile]'",
    action: async () => {
      const transcript = voiceCtx.lastTranscript;
      if (!transcript) return;
      
      setLoading(true);
      try {
        const apiKey = process.env.NEXT_PUBLIC_OPENAI_API_KEY;
        if (!apiKey) return;

        const candidatesList = candidates.map((c) => ({ id: c.id, name: c.name }));
        const bdList = businessDevs.map((b) => ({ id: b.id, name: b.name }));
        const profileList = profiles.map((p) => ({ id: p.id, name: p.name }));
        const outcomeList = LEAD_OUTCOME_OPTIONS.map((o) => ({ value: o.value, label: o.label }));

        const systemPrompt = `You are a filter extractor for the Leads page.
Extract the user's intent into a JSON object matching this schema:
{
  "outcomeFilter": string | "all",
  "bdFilter": string | "all",
  "candidateFilter": string | "all",
  "profileFilter": string | "all"
}

Available Data:
Outcomes: ${JSON.stringify(outcomeList)}
Candidates: ${JSON.stringify(candidatesList)}
Business Developers: ${JSON.stringify(bdList)}
Profiles: ${JSON.stringify(profileList)}

Match names fuzzily. For example, if the user says "John", find the candidate or BD named "John Smith" and use their ID.
If the user mentions a status like "active" or "pending", map it to the exact outcome value.
Return "all" for fields the user didn't mention.`;

        const response = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model: "gpt-4o-mini",
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: transcript }
            ]
          })
        });

        const data = await response.json();
        if (data.choices?.[0]?.message?.content) {
          const parsed = JSON.parse(data.choices[0].message.content);
          if (parsed.outcomeFilter) setOutcomeFilter(parsed.outcomeFilter);
          if (parsed.bdFilter) setBdFilter(parsed.bdFilter);
          if (parsed.candidateFilter && parsed.candidateFilter !== "all") setCandidateFilter([parsed.candidateFilter]);
          if (parsed.profileFilter) setProfileFilter(parsed.profileFilter);
          setPage(1);
        }
      } catch (err) {
        console.error("AI filter failed", err);
      } finally {
        setLoading(false);
      }
    }
  });

  useEffect(() => {
    void fetchData();
  }, [fetchData]);



  // Resolve the team member's own candidate once on mount
  useEffect(() => {
    if (role !== "team-member") return;
    authService
      .getMe()
      .then((me) => {
        if (!me?.candidate_id) return;
        setMeCandidateId(me.candidate_id);
        candidatesService
          .get(me.candidate_id)
          .then((c) => setMeCandidateName(c.name))
          .catch(() => {});
      })
      .catch(() => {});
  }, [role]);

  // Resolve the logged-in BD's own business-developer entity once on mount.
  // BD_TEAM_LEAD team members created under a team lead get auto-selected as
  // themselves on the lead form instead of picking from the full BD list.
  useEffect(() => {
    if (role !== "bd") return;
    authService
      .getMe()
      .then((me) => {
        if (me?.bd_entity_id) setMeBdEntityId(me.bd_entity_id);
      })
      .catch(() => {});
  }, [role]);

  const meBdEntityName = useMemo(() => {
    if (!meBdEntityId) return null;
    return businessDevs.find((b) => b.id === meBdEntityId)?.name ?? null;
  }, [meBdEntityId, businessDevs]);

  // Inactive BDs/candidates are hidden from the Add/Edit lead form's dropdowns,
  // but a value already selected (e.g. editing an older lead) stays visible so
  // it isn't silently blanked out.
  const activeBusinessDevs = useMemo(
    () => businessDevs.filter((b) => b.is_active !== false || b.id === form.bd_id),
    [businessDevs, form.bd_id],
  );

  const activeCandidates = useMemo(
    () => candidates.filter((c) => c.is_active !== false || c.id === form.candidate_id),
    [candidates, form.candidate_id],
  );

  const bdOptions = useMemo(
    () =>
      [...businessDevs]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((b) => [b.id, b.name] as [string, string]),
    [businessDevs],
  );

  const profileOptions = useMemo(
    () => [...profiles].sort((a, b) => a.name.localeCompare(b.name)),
    [profiles],
  );

  // Inactive profiles are hidden from the Add/Edit lead form, but a profile
  // already selected (e.g. editing an older lead) stays visible.
  const activeProfiles = useMemo(
    () =>
      profiles.filter(
        (p) => p.is_active !== false || p.id === form.resume_profile_id,
      ),
    [profiles, form.resume_profile_id],
  );

  // Profiles that belong to the currently selected BD in the form.
  const profilesForSelectedBd = useMemo(() => {
    if (!form.bd_id) return [];
    return activeProfiles.filter((p) => p.bd_id === form.bd_id);
  }, [activeProfiles, form.bd_id]);

  // Auto-select profile when BD changes in the form.
  useEffect(() => {
    if (!form.bd_id) return;
    const bdProfiles = activeProfiles.filter((p) => p.bd_id === form.bd_id);
    if (bdProfiles.length === 1) {
      if (form.resume_profile_id !== bdProfiles[0].id) {
        setForm((f) => ({ ...f, resume_profile_id: bdProfiles[0].id }));
      }
    } else if (bdProfiles.length > 1) {
      const currentIsValid = bdProfiles.some(
        (p) => p.id === form.resume_profile_id,
      );
      if (!currentIsValid && form.resume_profile_id !== "") {
        setForm((f) => ({ ...f, resume_profile_id: "" }));
      }
    }
    // If 0 profiles for this BD, leave current selection unchanged.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.bd_id]);

  // Auto-select BD when profile changes in the form.
  // Skipped when the BD field is locked to the logged-in BD themself (see
  // the "Business developer" FormField below) — their own selection wins.
  useEffect(() => {
    if (!form.resume_profile_id) return;
    if (isBD && modalMode === "create" && meBdEntityId) return;
    const selectedProfile = profiles.find((p) => p.id === form.resume_profile_id);
    if (selectedProfile?.bd_id && selectedProfile.bd_id !== form.bd_id) {
      setForm((f) => ({ ...f, bd_id: selectedProfile.bd_id! }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.resume_profile_id]);
  const candidateOptions = useMemo(
    () => [...candidates].sort((a, b) => a.name.localeCompare(b.name)),
    [candidates],
  );

  const filtersAreDefault = useMemo(
    () =>
      !debouncedSearch.trim() &&
      bdFilter === "all" &&
      profileFilter === "all" &&
      candidateFilter.length === 0 &&
      outcomeFilter === "all" &&
      convertedFilter === "all" &&
      sortFilter === "last_activity_desc" &&
      !dateFrom &&
      !dateTo,
    [
      debouncedSearch,
      bdFilter,
      profileFilter,
      candidateFilter,
      outcomeFilter,
      convertedFilter,
      sortFilter,
      dateFrom,
      dateTo,
    ],
  );

  const handleToggleConversion = async (lead: LeadListItem) => {
    if (!isSuperAdmin) return;
    setSavingLeadThreadId(lead.thread_id);
    try {
      // Toggle logic: If NO (derived or forced), cycle to Force YES.
      // Actually, let's keep it simple:
      // If currently true, force false. If currently false, force true.
      // For a more advanced cycle (Auto -> Yes -> No -> Auto),
      // we'd need to store the override state in the list item.
      // Since LeadListItem only has the final 'is_converted' boolean,
      // we'll just toggle it.
      const updated = await leadsService.update(lead.thread_id, {
        is_converted_override: !lead.is_converted,
      });
      patchLeadLocal(lead.thread_id, updated);
    } catch (e) {
      alert(
        e instanceof Error ? e.message : "Failed to update conversion status",
      );
    } finally {
      setSavingLeadThreadId(null);
    }
  };

  const displayStats = stats ?? EMPTY_STATS;

  const resetFilters = useCallback(() => {
    setDebouncedSearch("");
    setSearchResetKey((k) => k + 1);
    setBdFilter("all");
    setProfileFilter("all");
    setCandidateFilter([]);
    setOutcomeFilter("all");
    setConvertedFilter("all");
    setSortFilter("last_activity_desc");
    setDateFrom("");
    setDateTo("");
    setPage(1);
  }, []);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE) || 1);
  const rangeStart = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(page * PAGE_SIZE, total);

  /** Patches just the one row in local state — avoids a full-list refetch for a single-field edit. */
  const patchLeadLocal = (threadId: string, patch: Partial<LeadListItem>) => {
    setLeads((prev) =>
      prev.map((l) => (l.thread_id === threadId ? { ...l, ...patch } : l)),
    );
  };

  const handleLeadStatusChange = async (
    lead: LeadListItem,
    e: ChangeEvent<HTMLSelectElement>,
  ) => {
    const v = e.target.value;
    setSavingLeadThreadId(lead.thread_id);
    try {
      const updated = v === ""
        ? await interviewsService.updateLead(lead.thread_id, { clear_override: true })
        : await interviewsService.updateLead(lead.thread_id, { outcome_override: v });
      patchLeadLocal(lead.thread_id, {
        lead_outcome: updated.lead_outcome,
        lead_status_label: updated.lead_status_label,
        lead_source: updated.lead_source,
        lead_notes: updated.lead_notes,
        closed_sub_status: updated.closed_sub_status ?? null,
      });
    } catch (err) {
      alert(
        err instanceof Error ? err.message : "Failed to update lead status",
      );
    } finally {
      setSavingLeadThreadId(null);
    }
  };

  const handleClosedSubStatusChange = async (
    lead: LeadListItem,
    e: ChangeEvent<HTMLSelectElement>,
  ) => {
    const sub = e.target.value;
    setSavingLeadThreadId(lead.thread_id);
    try {
      await interviewsService.updateLead(lead.thread_id, { closed_sub_status: sub || null });
      patchLeadLocal(lead.thread_id, { closed_sub_status: sub || null });
    } catch (err) {
      alert(
        err instanceof Error ? err.message : "Failed to update closed sub-status",
      );
    } finally {
      setSavingLeadThreadId(null);
    }
  };

  const handleLeadCandidateSave = async (lead: LeadListItem, candidateId: string) => {
    try {
      const updated = await leadsService.update(lead.thread_id, { candidate_id: candidateId || null });
      patchLeadLocal(lead.thread_id, updated);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to update candidate");
    }
  };

  const handleLeadProfileSave = async (lead: LeadListItem, profileId: string) => {
    try {
      const updated = await leadsService.update(lead.thread_id, { resume_profile_id: profileId });
      patchLeadLocal(lead.thread_id, updated);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to update profile");
    }
  };

  const openCreateModal = () => {
    setModalMode("create");
    setEditingThreadId(null);
    setForm({
      company_id: "",
      resume_profile_id: "",
      role: "",
      salary_range: "",
      // Auto-select the logged-in BD as themselves
      bd_id: isBD && meBdEntityId ? meBdEntityId : "",
      // Auto-select the team member's own candidate
      candidate_id: isTeamMember && meCandidateId ? meCandidateId : "",
      notes: "",
      bd_notes: "",
      arrived_on: new Date().toISOString().split("T")[0],
    });
    setModalOpen(true);
  };

  const openEditModal = (lead: LeadListItem) => {
    setModalMode("edit");
    setEditingThreadId(lead.thread_id);
    setForm({
      company_id: lead.company_id,
      resume_profile_id: lead.resume_profile_id,
      role: lead.primary_role ?? "",
      salary_range: lead.salary_range ?? "",
      bd_id: lead.primary_bd_id ?? "",
      candidate_id: lead.candidate_id ?? "",
      notes: lead.lead_notes ?? "",
      bd_notes: lead.bd_notes ?? "",
      arrived_on: lead.lead_arrival_date || "",
      is_converted_override: lead.is_converted_override ?? null,
    });
    setModalOpen(true);
  };

  const openDetailModal = (lead: LeadListItem) => {
    setDetailLead(lead);
    setDetailLoading(true);
    void (async () => {
      try {
        const fresh = await leadsService.get(lead.thread_id);
        setDetailLead(fresh);
      } catch (e) {
        alert(e instanceof Error ? e.message : "Failed to load lead");
        setDetailLead(null);
      } finally {
        setDetailLoading(false);
      }
    })();
  };

  const handleFillFromMessage = async () => {
    const message = leadMessage.trim();
    if (!message) return;
    setParsingMessage(true);
    setParseNotes(null);
    const ok: string[] = [];
    const warn: string[] = [];
    try {
      const candidateLocked = isTeamMember && !!meCandidateId;
      const res = await leadsService.parseMessage({
        message,
        companies: companies.map((c) => ({ id: c.id, name: c.name })),
        resume_profiles: activeProfiles.map((p) => ({ id: p.id, name: p.name })),
        candidates: candidateLocked
          ? []
          : activeCandidates.map((c) => ({ id: c.id, name: c.name })),
        job_roles: jobRoles.map((r) => ({ id: r.id, name: r.name })),
      });

      let companyId = res.company_id || "";
      if (companyId) {
        ok.push(`Company: ${companies.find((c) => c.id === companyId)?.name}`);
      } else if (res.company_name) {
        const created = await companiesService.create({ name: res.company_name, is_staffing_firm: false });
        setCompanies((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
        companyId = created.id;
        ok.push(`Company: ${created.name} (new — created)`);
      } else {
        warn.push("No company found in the message.");
      }

      let roleName = "";
      if (res.job_role_name) {
        roleName = res.job_role_name;
        if (!res.job_role_exists) {
          const created = await jobRolesService.create(res.job_role_name);
          roleName = created.name;
          setJobRoles((prev) =>
            prev.some((r) => r.id === created.id)
              ? prev
              : [...prev, created].sort((a, b) => a.name.localeCompare(b.name)),
          );
          ok.push(`Role: ${roleName} (new — created)`);
        } else {
          ok.push(`Role: ${roleName}`);
        }
      } else {
        warn.push("No role/title found in the message.");
      }

      const profile = profiles.find((p) => p.id === res.resume_profile_id);
      if (profile) ok.push(`Profile: ${profile.name}`);
      else warn.push("Profile name didn't match any resume profile — select it manually.");

      const candidate = candidates.find((c) => c.id === res.candidate_id);
      if (!candidateLocked) {
        if (candidate) ok.push(`Candidate: ${candidate.name}`);
        else warn.push("Dev didn't match any candidate — select it manually.");
      }

      // The message's date/time is the interview's; the lead itself arrived today.
      const now = new Date();
      const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      setForm((f) => ({
        ...f,
        company_id: companyId || f.company_id,
        role: roleName || f.role,
        resume_profile_id: profile ? profile.id : f.resume_profile_id,
        candidate_id: !candidateLocked && candidate ? candidate.id : f.candidate_id,
        arrived_on: today,
      }));
      setFirstInterview({
        round: res.round || "1st",
        interviewer: res.interviewer || "",
        interview_date: res.interview_date || "",
        time_est: res.time_est ? res.time_est.slice(0, 5) : "",
      });
      setParseNotes({ ok, warn });
    } catch (e) {
      setParseNotes({ ok, warn: [e instanceof Error ? e.message : "Could not read the message."] });
    } finally {
      setParsingMessage(false);
    }
  };

  const handleSubmitLead = async () => {
    if (modalMode === "create") {
      // Auto-create company if user typed a new name without clicking Create in dropdown
      let companyId = form.company_id;
      if (!companyId && comboboxRef.current) {
        companyId = (await comboboxRef.current.createIfNeeded()) ?? "";
      }
      if (!companyId || !form.resume_profile_id || !form.role.trim()) {
        alert("Company, resume profile, and role are required.");
        return;
      }
      setSubmitting(true);
      try {
        const payload: LeadCreate = {
          company_id: companyId,
          resume_profile_id: form.resume_profile_id,
          role: form.role.trim(),
          salary_range: form.salary_range?.trim() || null,
          bd_id: form.bd_id || null,
          candidate_id: form.candidate_id?.trim() || null,
          notes: form.notes?.trim() || null,
          bd_notes: form.bd_notes?.trim() || null,
          arrived_on: form.arrived_on || null,
          // Pass the active dept context so multi-dept candidates get stamped correctly
          active_department_id: departmentId || null,
          round: firstInterview?.round || null,
          interviewer: firstInterview?.interviewer.trim() || null,
          interview_date: firstInterview?.interview_date || null,
          time_est: firstInterview?.time_est || null,
        };
        await leadsService.create(payload);
        resetLeadFormModal();
        await fetchData();
      } catch (e) {
        alert(e instanceof Error ? e.message : "Failed to create lead");
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!editingThreadId) return;
    // Auto-create company if user typed a new name without clicking Create in dropdown
    let editCompanyId = form.company_id;
    if (!editCompanyId && comboboxRef.current) {
      editCompanyId = (await comboboxRef.current.createIfNeeded()) ?? "";
    }
    if (!editCompanyId || !form.resume_profile_id || !form.role.trim()) {
      alert("Company, resume profile, and role are required.");
      return;
    }
    setSubmitting(true);
    try {
      const updated = await leadsService.update(editingThreadId, {
        company_id: editCompanyId,
        resume_profile_id: form.resume_profile_id,
        role: form.role.trim(),
        salary_range: form.salary_range?.trim() || null,
        bd_id: form.bd_id || null,
        candidate_id: form.candidate_id?.trim() || null,
        notes: form.notes?.trim() || null,
        bd_notes: form.bd_notes?.trim() || null,
        arrived_on: form.arrived_on || null,
        is_converted_override: isSuperAdmin
          ? form.is_converted_override
          : undefined,
      });
      resetLeadFormModal();
      // A single-lead edit doesn't need the full multi-endpoint fetchData() — patch this
      // row locally instead.
      patchLeadLocal(editingThreadId, updated);
    } catch (e) {
      alert(e instanceof Error ? e.message : "Failed to update lead");
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDeleteLead = async () => {
    if (!deleteLead) return;
    setDeleteSubmitting(true);
    try {
      await leadsService.delete(deleteLead.thread_id);
      setDeleteLead(null);
      await fetchData();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Failed to delete lead");
    } finally {
      setDeleteSubmitting(false);
    }
  };

  const resetLeadFormModal = () => {
    setLeadMessage("");
    setParseNotes(null);
    setFirstInterview(null);
    setModalOpen(false);
    setEditingThreadId(null);
    setModalMode("create");
  };

  const closeLeadFormModal = () => {
    if (submitting) return;
    resetLeadFormModal();
  };

  const compactLabel =
    "text-[10px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide";
  /** Tighter than modal defaults — keeps the filter bar short. */
  const filterSelectClass = `${selectClass} text-xs py-1.5 px-2 min-h-[2rem] rounded-lg`;
  /** Same but w-auto so it works inside a non-wrapping flex row. */
  const filterSelectCompact = `${filterSelectClass} !w-auto shrink-0`;

  if (loading && !initialFetchDone.current) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={fetchData} />;

  return (
    <div className="space-y-6 animate-fade-in pb-10">
      <PageHeader
        title="Leads"
        action={
          canMutateLeads ? (
            <button
              type="button"
              onClick={openCreateModal}
              className={buttonPrimary}
            >
              <Plus size={16} />
              Add lead
            </button>
          ) : null
        }
      />


      <div className="rounded-[20px] border border-white/60 dark:border-white/[0.08] bg-white/40 dark:bg-white/[0.06] backdrop-blur-3xl shadow-[0_2px_20px_rgba(0,0,0,0.06)] dark:shadow-[0_2px_20px_rgba(0,0,0,0.25)] p-2.5 w-full flex flex-col gap-2.5">
        <div className="flex flex-col xl:flex-row items-stretch xl:items-center gap-2.5 w-full">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 flex-1 gap-2 sm:gap-2.5">
            {[
              { title: "Total", value: Math.max(0, displayStats.total_leads - displayStats.dropped), emoji: "😎", color: "text-teal-700 dark:text-teal-300", bg: "bg-teal-500/10 dark:bg-teal-500/20" },
              { title: "Progressed", value: displayStats.converted, emoji: "😄", color: "text-violet-700 dark:text-violet-300", bg: "bg-violet-500/10 dark:bg-violet-500/20" },
              { title: "Rejected", value: displayStats.rejected, emoji: "😞", color: "text-red-700 dark:text-red-300", bg: "bg-red-500/10 dark:bg-red-500/20" },
              { title: "Dropped", value: displayStats.dropped, emoji: "🙁", color: "text-amber-700 dark:text-amber-300", bg: "bg-amber-500/10 dark:bg-amber-500/20" },
              { title: "Closed · Active", value: displayStats.closed_won, emoji: "😌", color: "text-emerald-700 dark:text-emerald-300", bg: "bg-emerald-500/10 dark:bg-emerald-500/20" },
              { title: "Closed · Lost", value: displayStats.closed_lost, emoji: "😔", color: "text-rose-700 dark:text-rose-300", bg: "bg-rose-500/10 dark:bg-rose-500/20" },
            ].map((s, i) => (
              <div key={i} className={`flex items-center gap-2.5 px-3 py-2.5 min-w-0 rounded-xl transition-all duration-200 hover:scale-[1.02] ${s.bg}`}>
                <div className={`flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-full bg-white/60 dark:bg-black/20 ${s.color}`}>
                  <span className="text-xs sm:text-sm leading-none" aria-hidden="true">{s.emoji}</span>
                </div>
                <div className="min-w-0 flex-1 overflow-hidden">
                  <p className={`text-[10px] sm:text-[11px] font-bold uppercase tracking-wider leading-tight mb-0.5 truncate opacity-85 ${s.color}`} title={s.title}>
                    {s.title}
                  </p>
                  <p className="text-base sm:text-lg font-extrabold leading-none text-slate-900 dark:text-white truncate">
                    {s.value}
                  </p>
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setStatsExpanded(!statsExpanded)}
            className="flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-bold rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white/70 dark:bg-white/[0.04] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.08] transition-all shrink-0 min-h-[44px] xl:min-h-0 cursor-pointer shadow-sm hover:shadow-md"
            aria-expanded={statsExpanded}
          >
            <span>{statsExpanded ? "Hide More" : "Show More"}</span>
            <ChevronDown
              size={15}
              className={`transform transition-transform duration-200 ${statsExpanded ? "rotate-180" : ""}`}
            />
          </button>
        </div>

        {statsExpanded && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-2.5 border-t border-slate-200/50 dark:border-white/[0.06] pt-2.5 animate-in fade-in slide-in-from-top-2 duration-200">
            {[
              { title: "On Hold", value: displayStats.on_hold, emoji: "⏸️", color: "text-sky-700 dark:text-sky-300", bg: "bg-sky-500/10 dark:bg-sky-500/20" },
              { title: "Dead", value: displayStats.dead, emoji: "💀", color: "text-stone-700 dark:text-stone-300", bg: "bg-stone-500/10 dark:bg-stone-500/20" },
              { title: "Legit Leads + Dropped", value: total, emoji: "😀", color: "text-indigo-700 dark:text-indigo-300", bg: "bg-indigo-500/10 dark:bg-indigo-500/20" },
            ].map((s, i) => (
              <div key={i} className={`flex items-center gap-2.5 px-3 py-2.5 min-w-0 rounded-xl transition-all duration-200 hover:scale-[1.02] ${s.bg}`}>
                <div className={`flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-full bg-white/60 dark:bg-black/20 ${s.color}`}>
                  <span className="text-xs sm:text-sm leading-none" aria-hidden="true">{s.emoji}</span>
                </div>
                <div className="min-w-0 flex-1 overflow-hidden">
                  <p className={`text-[10px] sm:text-[11px] font-bold uppercase tracking-wider leading-tight mb-0.5 truncate opacity-85 ${s.color}`} title={s.title}>
                    {s.title}
                  </p>
                  <p className="text-base sm:text-lg font-extrabold leading-none text-slate-900 dark:text-white truncate">
                    {s.value}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      {displayStats.other > 0 && (
        <p className="text-xs text-slate-500 dark:text-slate-400 -mt-2">
          {displayStats.other} lead{displayStats.other === 1 ? "" : "s"} in
          other states (e.g. in pipeline).
        </p>
      )}

      <div className="rounded-xl border border-white/60 dark:border-white/[0.08] bg-white/35 dark:bg-white/[0.05] backdrop-blur-3xl shadow-[0_2px_20px_rgba(0,0,0,0.06)] dark:shadow-[0_2px_20px_rgba(0,0,0,0.25)] p-3 sm:p-4">
        {(() => {
          const lSel =
            "w-auto shrink-0 rounded-lg border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#12141c] px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 outline-none transition-all hover:border-slate-300 dark:hover:border-white/[0.12] focus:border-indigo-500/50 focus:ring-1 focus:ring-indigo-500/20 appearance-none cursor-pointer min-h-[2.25rem]";
          const extraCount = [
            sortFilter !== "last_activity_desc",
            !!dateFrom,
            !!dateTo,
          ].filter(Boolean).length;
          const anyFilter = !filtersAreDefault;
          return (
            <div className="flex flex-col gap-2 mb-3">
              {/* Primary filter row */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[180px]">
                  <LeadsSearchField
                    resetKey={searchResetKey}
                    onDebouncedChange={setDebouncedSearch}
                  />
                </div>
                <select
                  value={outcomeFilter}
                  onChange={(e) => {
                    setOutcomeFilter(e.target.value);
                    setPage(1);
                  }}
                  className={lSel}
                >
                  <option value="all">Any outcome</option>
                  {LEAD_OUTCOME_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <select
                  value={convertedFilter}
                  onChange={(e) => {
                    setConvertedFilter(e.target.value);
                    setPage(1);
                  }}
                  className={lSel}
                >
                  <option value="all">Any conversion</option>
                  <option value="true">Progressed</option>
                  <option value="false">Not Progressed</option>
                </select>
                <CandidateFilterMenu
                  candidates={candidateOptions}
                  selected={candidateFilter}
                  onChange={(ids) => {
                    setCandidateFilter(ids);
                    setPage(1);
                  }}
                />
                <select
                  value={bdFilter}
                  onChange={(e) => {
                    setBdFilter(e.target.value);
                    setPage(1);
                  }}
                  className={lSel}
                >
                  <option value="all">All BDs</option>
                  {bdOptions.map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
                <select
                  value={profileFilter}
                  onChange={(e) => {
                    setProfileFilter(e.target.value);
                    setPage(1);
                  }}
                  className={lSel}
                >
                  <option value="all">All profiles</option>
                  {profileOptions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setShowExtraFilters((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-all cursor-pointer min-h-[2.25rem] ${
                    showExtraFilters || extraCount > 0
                      ? "border-indigo-400/60 dark:border-indigo-500/40 bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300"
                      : "bg-white dark:bg-[#12141c] border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-white/[0.12]"
                  }`}
                >
                  <SlidersHorizontal size={12} className="shrink-0" />
                  Filters
                  {extraCount > 0 && (
                    <span className="flex h-4 w-4 items-center justify-center rounded-full bg-indigo-500 text-[10px] font-bold text-white leading-none">
                      {extraCount}
                    </span>
                  )}
                  <ChevronDown
                    size={12}
                    className={`shrink-0 transition-transform ${showExtraFilters ? "rotate-180" : ""}`}
                  />
                </button>
                {anyFilter && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="text-xs font-medium text-slate-400 hover:text-rose-500 dark:hover:text-rose-400 transition-colors"
                  >
                    Clear all
                  </button>
                )}
              </div>

              {/* Expandable extra filters */}
              {showExtraFilters && (
                <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-white/[0.05] animate-fade-in overflow-x-auto pb-0.5">
                  <select
                    value={sortFilter}
                    onChange={(e) => {
                      setSortFilter(e.target.value as LeadListSort);
                      setPage(1);
                    }}
                    className={lSel}
                  >
                    {SORT_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  <div className="shrink-0">
                    <DateRangeFilter
                      from={dateFrom}
                      to={dateTo}
                      onFromChange={(v) => {
                        setDateFrom(v);
                        setPage(1);
                      }}
                      onToChange={(v) => {
                        setDateTo(v);
                        setPage(1);
                      }}
                      onClear={() => {
                        setDateFrom("");
                        setDateTo("");
                        setPage(1);
                      }}
                    />
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {leads.length === 0 ? (
          <EmptyState
            message={
              total === 0 && filtersAreDefault
                ? "No leads yet — click Add lead or create interviews from the Interviews page."
                : "No matches — adjust filters or search."
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-full table-auto text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-white/[0.06] text-xs uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 pr-3 font-medium">Company</th>
                  <th className="py-2.5 pr-3 font-medium">Status</th>
                  <th className="py-2.5 pr-3 font-medium">Entertains</th>
                  <th className="hidden md:table-cell py-2.5 pr-3 font-medium">
                    Role
                  </th>
                  <th className="hidden xl:table-cell py-2.5 pr-3 font-medium">
                    BD
                  </th>
                  <th className="hidden xl:table-cell py-2.5 pr-3 font-medium">
                    Profile
                  </th>
                  <th className="hidden md:table-cell py-2.5 pr-3 font-medium">
                    Conv.
                  </th>
                  <th className="hidden md:table-cell py-2.5 pr-3 font-medium">
                    Rounds
                  </th>
                  <th className="py-2.5 pr-3 font-medium">Arrived</th>
                  <th className="hidden sm:table-cell py-2.5 text-center font-medium">
                    Interviews
                  </th>
                  <th className="py-2.5 text-right font-medium w-[1%] whitespace-nowrap pl-2">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/[0.04]">
                {leads.map((l) => (
                  <tr
                    key={l.thread_id}
                    className="hover:bg-slate-50/80 dark:hover:bg-white/[0.02]"
                  >
                    <td className="py-2.5 pr-3 text-slate-800 dark:text-slate-200">
                      {l.company_name ?? "—"}
                    </td>
                    <td className="py-2.5 pr-3 align-top">
                      {canEditLeadStatus ? (
                        <div className="flex flex-col gap-1 w-full max-w-[min(100%,260px)]">
                          <div className="relative inline-block w-full">
                            <select
                              value={
                                l.lead_source === "explicit" && l.lead_outcome
                                  ? l.lead_outcome
                                  : ""
                              }
                              disabled={savingLeadThreadId === l.thread_id}
                              onChange={(e) => void handleLeadStatusChange(l, e)}
                              className={`w-full rounded-lg border pl-2 pr-7 py-1.5 text-xs appearance-none cursor-pointer ${getLeadOutcomeSelectShellClass(l.lead_outcome, l.closed_sub_status)}`}
                              aria-label="Lead status"
                            >
                              <option value="">
                                {l.lead_source === "explicit" && l.lead_outcome
                                  ? "Use status from interviews"
                                  : l.lead_status_label || "—"}
                              </option>
                              {LEAD_OUTCOME_OPTIONS.filter(
                                (o) =>
                                  !(
                                    l.lead_source === "derived" &&
                                    (l.lead_outcome || "").toLowerCase() ===
                                      "active" &&
                                    o.value === "active"
                                  ),
                              ).map((o) => (
                                <option key={o.value} value={o.value}>
                                  {o.label}
                                </option>
                              ))}
                            </select>
                            <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 pointer-events-none opacity-60" />
                          </div>
                          {(l.lead_outcome || "").toLowerCase() === "closed" && (
                            <div className="relative inline-block w-full">
                              <select
                                value={l.closed_sub_status || "active"}
                                disabled={savingLeadThreadId === l.thread_id}
                                onChange={(e) => void handleClosedSubStatusChange(l, e)}
                                className={`w-full rounded-lg border pl-2 pr-7 py-1 text-[11px] appearance-none cursor-pointer ${getLeadOutcomeSelectShellClass("closed", l.closed_sub_status)}`}
                                aria-label="Closed sub-status"
                              >
                                <option value="active">Active (Won)</option>
                                <option value="lost">Lost</option>
                              </select>
                              <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3 h-3 pointer-events-none opacity-60" />
                            </div>
                          )}
                        </div>
                      ) : (
                        <LeadOutcomeBadge
                          outcome={l.lead_outcome || ""}
                          label={l.lead_status_label || "—"}
                          closedSubStatus={l.closed_sub_status}
                        />
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-800 dark:text-slate-200">
                      <EditableCandidateCell
                        candidateId={l.candidate_id}
                        candidateName={l.candidate_name}
                        candidates={activeCandidates}
                        editable={canMutateLeads}
                        optional
                        onSave={(id) => handleLeadCandidateSave(l, id)}
                      />
                    </td>
                    <td className="hidden md:table-cell py-2.5 pr-3 text-slate-800 dark:text-slate-200">
                      {l.primary_role ?? "—"}
                    </td>
                    <td className="hidden xl:table-cell py-2.5 pr-3 text-slate-800 dark:text-slate-200">
                      {l.primary_bd_name ? (
                        <BdAvatar bd={{ id: l.primary_bd_id ?? l.primary_bd_name, name: l.primary_bd_name }} size={20} />
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="hidden xl:table-cell py-2.5 pr-3">
                      <EditableProfileCell
                        profileId={l.resume_profile_id}
                        profileName={l.resume_profile_name}
                        profiles={activeProfiles}
                        editable={canMutateLeads}
                        onSave={(id) => handleLeadProfileSave(l, id)}
                      />
                    </td>
                    <td className="hidden md:table-cell py-2.5 pr-3">
                      {isSuperAdmin ? (
                        <button
                          onClick={() => void handleToggleConversion(l)}
                          disabled={savingLeadThreadId === l.thread_id}
                          className="group relative flex items-center justify-center transition-opacity hover:opacity-80 disabled:opacity-50"
                          title="Click to toggle conversion override"
                        >
                          {l.is_converted ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/15 px-2 py-0.5 text-[10px] font-bold text-violet-700 dark:text-violet-300 ring-1 ring-violet-500/20">
                              <Check size={10} className="shrink-0" />
                              YES
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-white/5 px-2 py-0.5 text-[10px] font-bold text-slate-500 dark:text-slate-400 ring-1 ring-slate-200 dark:ring-white/10">
                              <Ban size={10} className="shrink-0" />
                              NO
                            </span>
                          )}
                        </button>
                      ) : l.is_converted ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/15 px-2 py-0.5 text-[10px] font-bold text-violet-700 dark:text-violet-300">
                          <Check size={10} className="shrink-0" />
                          YES
                        </span>
                      ) : (
                        <span className="text-[10px] font-medium text-slate-400 dark:text-slate-600">
                          NO
                        </span>
                      )}
                    </td>
                    <td className="hidden md:table-cell py-2.5 pr-3 tabular-nums text-slate-700 dark:text-slate-300">
                      {l.interview_count}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                      {l.lead_arrival_date
                        ? formatDate(l.lead_arrival_date)
                        : "—"}
                    </td>
                    <td className="hidden sm:table-cell py-2.5 align-middle text-center">
                      {l.first_interview_id ? (
                        <Link
                          href={`/interviews?id=${l.first_interview_id}`}
                          className="inline-flex items-center justify-center gap-1.5 text-indigo-600 dark:text-indigo-400 hover:underline font-medium mx-auto"
                        >
                          <ExternalLink
                            size={14}
                            className="shrink-0 opacity-90"
                            aria-hidden
                          />
                          View interviews
                        </Link>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-2.5 align-middle text-right pl-2">
                      <div className="inline-flex items-center justify-end gap-0.5">
                        <button
                          type="button"
                          onClick={() => openDetailModal(l)}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-white/[0.06] dark:hover:text-slate-200"
                          title="View lead"
                          aria-label="View lead"
                        >
                          <Eye size={16} />
                        </button>
                        {canMutateLeads ? (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(l)}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-indigo-600 dark:hover:bg-white/[0.06] dark:hover:text-indigo-400"
                              title="Edit lead"
                              aria-label="Edit lead"
                            >
                              <Pencil size={16} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteLead(l)}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                              title="Delete lead"
                              aria-label="Delete lead"
                            >
                              <Trash2 size={16} />
                            </button>
                          </>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {total > 0 ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 dark:border-white/[0.06] pt-4">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Showing{" "}
              <strong className="text-slate-700 dark:text-slate-200">
                {rangeStart}–{rangeEnd}
              </strong>{" "}
              of{" "}
              <strong className="text-slate-700 dark:text-slate-200">
                {total}
              </strong>{" "}
              (page {page} of {totalPages}).{" "}
              <span className="text-slate-500 dark:text-slate-500">
                {PAGE_SIZE} per page
              </span>
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                className={`${buttonSecondary} text-sm py-1.5 px-3 disabled:opacity-50 disabled:pointer-events-none`}
              >
                Previous
              </button>
              <span className="text-sm text-slate-600 dark:text-slate-400 tabular-nums">
                {page} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages}
                className={`${buttonSecondary} text-sm py-1.5 px-3 disabled:opacity-50 disabled:pointer-events-none`}
              >
                Next
              </button>
            </div>
          </div>
        ) : null}
      </div>

      <Modal
        open={modalOpen}
        onClose={closeLeadFormModal}
        title={modalMode === "create" ? "Add lead" : "Edit lead"}
        size="lg"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-4">
          {modalMode === "create" && (
            <div className="col-span-1 sm:col-span-2 rounded-xl border border-dashed border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/40 dark:bg-indigo-500/[0.04] p-3">
              <FormField label="Paste lead message (optional)">
                <textarea
                  value={leadMessage}
                  onChange={(e) => setLeadMessage(e.target.value)}
                  rows={5}
                  className={textareaClass}
                  placeholder={"Interview Scheduled!\nAgency/End Client: …\nRole/Title: …\nRound: …\nDev: …\nProfile Name: …\nInterviewer: …\nDate and Time: …"}
                />
              </FormField>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleFillFromMessage}
                  disabled={!leadMessage.trim() || parsingMessage}
                  className={`${buttonSecondary} inline-flex items-center gap-1.5 disabled:opacity-50`}
                >
                  {parsingMessage ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                  {parsingMessage ? "Reading message…" : "Fill form from message"}
                </button>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Review the fields below, then create the lead.
                </span>
              </div>
              {parseNotes && (
                <ul className="mt-2 space-y-0.5 text-xs">
                  {parseNotes.ok.map((n) => (
                    <li key={n} className="text-emerald-600 dark:text-emerald-400">✓ {n}</li>
                  ))}
                  {parseNotes.warn.map((n) => (
                    <li key={n} className="text-amber-600 dark:text-amber-400">! {n}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <FormField label="Company">
            <CompanyCombobox
              ref={comboboxRef}
              companies={companies}
              value={form.company_id}
              onChange={(id) => setForm((f) => ({ ...f, company_id: id }))}
              onCompanyCreated={(c) =>
                setCompanies((prev) =>
                  [...prev, c].sort((a, b) => a.name.localeCompare(b.name)),
                )
              }
            />
          </FormField>
          <FormField label="Business developer (optional)">
            {isBD && modalMode === "create" && meBdEntityId ? (
              // BD team member: lead is always attributed to themselves — read-only.
              <div
                className={`${selectClass} flex items-center gap-2 bg-slate-50 dark:bg-white/[0.03] cursor-not-allowed opacity-80`}
              >
                <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-500/20 text-[9px] font-bold text-indigo-700 dark:text-indigo-300">
                  {meBdEntityName
                    ? meBdEntityName
                        .split(" ")
                        .filter(Boolean)
                        .map((p) => p[0])
                        .slice(0, 2)
                        .join("")
                        .toUpperCase()
                    : "…"}
                </span>
                <span className="text-sm text-slate-800 dark:text-slate-200">
                  {meBdEntityName ?? "Loading…"}
                </span>
              </div>
            ) : (
              <SearchableSelect
                options={activeBusinessDevs.map((b) => ({ id: b.id, label: b.name }))}
                value={form.bd_id || ""}
                onChange={(id) => setForm((f) => ({ ...f, bd_id: id }))}
                placeholder="Select BD…"
              />
            )}
          </FormField>
          <FormField
            label={
              profilesForSelectedBd.length > 0
                ? `Resume profile (${profilesForSelectedBd.length} for this BD)`
                : "Resume profile"
            }
          >
            <SearchableSelect
              options={(profilesForSelectedBd.length > 0
                ? profilesForSelectedBd
                : activeProfiles
              ).map((p) => ({ id: p.id, label: p.name }))}
              value={form.resume_profile_id}
              onChange={(id) =>
                setForm((f) => ({ ...f, resume_profile_id: id }))
              }
              placeholder={
                profilesForSelectedBd.length === 1
                  ? profilesForSelectedBd[0].name
                  : "Select profile…"
              }
              required
            />
            {profilesForSelectedBd.length > 1 && (
              <p className="mt-1 text-xs text-indigo-500 dark:text-indigo-400">
                Showing {profilesForSelectedBd.length} profiles for this BD —
                select one.
              </p>
            )}
            {form.bd_id && profilesForSelectedBd.length === 0 && (
              <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
                No profiles assigned to this BD — showing all.
              </p>
            )}
          </FormField>
          <FormField label="Role / job title">
            <RoleCombobox
              roles={jobRoles}
              value={form.role}
              onChange={(name) => setForm((f) => ({ ...f, role: name }))}
              onRoleCreated={(r) =>
                setJobRoles((prev) =>
                  [...prev, r].sort((a, b) => a.name.localeCompare(b.name)),
                )
              }
              placeholder="e.g. Senior Software Engineer"
              required
            />
          </FormField>
          <FormField label="Lead arrived on">
            <input
              type="date"
              value={form.arrived_on || ""}
              onChange={(e) =>
                setForm((f) => ({ ...f, arrived_on: e.target.value }))
              }
              className={inputClass}
              required
            />
          </FormField>
          <FormField label="Salary range (optional)">
            <input
              value={form.salary_range || ""}
              onChange={(e) =>
                setForm((f) => ({ ...f, salary_range: e.target.value }))
              }
              className={inputClass}
              placeholder="e.g. $150k – $180k"
            />
          </FormField>
          <FormField label="Entertains By (Candidate)">
            {isTeamMember && modalMode === "create" && meCandidateId ? (
              // Team member: show their own candidate as a read-only display
              <div
                className={`${selectClass} flex items-center gap-2 bg-slate-50 dark:bg-white/[0.03] cursor-not-allowed opacity-80`}
              >
                <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-500/20 text-[9px] font-bold text-indigo-700 dark:text-indigo-300">
                  {meCandidateName
                    ? meCandidateName
                        .split(" ")
                        .filter(Boolean)
                        .map((p) => p[0])
                        .slice(0, 2)
                        .join("")
                        .toUpperCase()
                    : "…"}
                </span>
                <span className="text-sm text-slate-800 dark:text-slate-200">
                  {meCandidateName ?? "Loading…"}
                </span>
              </div>
            ) : (
              <SearchableSelect
                options={activeCandidates
                  .slice()
                  .sort((a, b) => a.name.localeCompare(b.name))
                  .map((c) => ({ id: c.id, label: c.name }))}
                value={form.candidate_id || ""}
                onChange={(id) => setForm((f) => ({ ...f, candidate_id: id }))}
                placeholder="Select candidate…"
              />
            )}
          </FormField>
          {modalMode === "create" && firstInterview && (
            <div className="col-span-1 sm:col-span-2 grid grid-cols-1 sm:grid-cols-4 gap-x-4 gap-y-3 border-t border-slate-100 dark:border-white/[0.06] pt-3">
              <p className="sm:col-span-4 text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                First interview (from message)
              </p>
              <FormField label="Round">
                <select
                  value={firstInterview.round}
                  onChange={(e) => setFirstInterview((fi) => fi && { ...fi, round: e.target.value })}
                  className={selectClass}
                >
                  {LEAD_ROUND_OPTIONS.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </FormField>
              <FormField label="Interviewer">
                <input
                  value={firstInterview.interviewer}
                  onChange={(e) => setFirstInterview((fi) => fi && { ...fi, interviewer: e.target.value })}
                  className={inputClass}
                />
              </FormField>
              <FormField label="Interview date">
                <input
                  type="date"
                  value={firstInterview.interview_date}
                  onChange={(e) => setFirstInterview((fi) => fi && { ...fi, interview_date: e.target.value })}
                  className={inputClass}
                />
              </FormField>
              <FormField label="Time (EST)">
                <input
                  type="time"
                  value={firstInterview.time_est}
                  onChange={(e) => setFirstInterview((fi) => fi && { ...fi, time_est: e.target.value })}
                  className={inputClass}
                />
              </FormField>
            </div>
          )}
          {isSuperAdmin && modalMode === "edit" && (
            <FormField label="Conversion Override (Superadmin)">
              <select
                value={
                  form.is_converted_override === null
                    ? "auto"
                    : form.is_converted_override
                      ? "true"
                      : "false"
                }
                onChange={(e) => {
                  const val = e.target.value;
                  setForm((f) => ({
                    ...f,
                    is_converted_override:
                      val === "auto" ? null : val === "true",
                  }));
                }}
                className={selectClass}
              >
                <option value="auto">Auto (Derived from interviews)</option>
                <option value="true">Force YES (Progressed)</option>
                <option value="false">Force NO (Not Progressed)</option>
              </select>
            </FormField>
          )}
          {(isTeamMember || isSuperAdmin || isBdTeamLead) && (
            <div className="sm:col-span-2">
              <FormField label="Team Notes">
                <textarea
                  value={form.notes || ""}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, notes: e.target.value }))
                  }
                  className={textareaClass}
                  rows={2}
                  placeholder="Internal context for this lead (visible to team)…"
                />
              </FormField>
            </div>
          )}
          {(isBD || isSuperAdmin || isDeptLead || isBdTeamLead) && (
            <div className="sm:col-span-2">
              <FormField label="BD Notes">
                <textarea
                  value={form.bd_notes || ""}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, bd_notes: e.target.value }))
                  }
                  className={textareaClass}
                  rows={2}
                  placeholder="BD-facing notes for this lead…"
                />
              </FormField>
            </div>
          )}
        </div>
        <div className="mt-6 flex justify-end gap-3 border-t border-slate-100 dark:border-white/[0.06] pt-4">
          <button
            type="button"
            onClick={closeLeadFormModal}
            disabled={submitting}
            className={buttonSecondary}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleSubmitLead()}
            disabled={submitting}
            className={`${buttonPrimary} disabled:opacity-60`}
          >
            {submitting
              ? modalMode === "create"
                ? "Creating…"
                : "Saving…"
              : modalMode === "create"
                ? "Create lead"
                : "Save changes"}
          </button>
        </div>
      </Modal>

      <Modal
        open={detailLead !== null}
        onClose={() => !detailLoading && setDetailLead(null)}
        title="Lead details"
        size="lg"
        headerActions={
          detailLead && canMutateLeads ? (
            <>
              <button
                type="button"
                onClick={() => {
                  const l = detailLead;
                  setDetailLead(null);
                  openEditModal(l);
                }}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.07] hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
                title="Edit lead"
                aria-label="Edit lead"
              >
                <Pencil size={16} />
              </button>
              <button
                type="button"
                onClick={() => {
                  const l = detailLead;
                  setDetailLead(null);
                  setDeleteLead(l);
                }}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600 dark:hover:text-red-400 transition-colors"
                title="Delete lead"
                aria-label="Delete lead"
              >
                <Trash2 size={16} />
              </button>
            </>
          ) : undefined
        }
      >
        {detailLead ? (
          <div className="space-y-4">
            {detailLoading ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Refreshing…
              </p>
            ) : null}
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3 text-sm">
              <div>
                <dt className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                  Company
                </dt>
                <dd className="mt-0.5 text-slate-900 dark:text-slate-100">
                  {detailLead.company_name ?? "—"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                  Status
                </dt>
                <dd className="mt-0.5">
                  <LeadOutcomeBadge
                    outcome={detailLead.lead_outcome || ""}
                    label={detailLead.lead_status_label || "—"}
                  />
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                  Entertains
                </dt>
                <dd className="mt-0.5 text-slate-900 dark:text-slate-100">
                  {detailLead.candidate_name ?? "—"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                  BD
                </dt>
                <dd className="mt-0.5 text-slate-900 dark:text-slate-100">
                  {detailLead.primary_bd_name ? (
                    <BdAvatar bd={{ id: detailLead.primary_bd_id ?? detailLead.primary_bd_name, name: detailLead.primary_bd_name }} size={20} />
                  ) : (
                    "—"
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                  Resume profile
                </dt>
                <dd className="mt-0.5 text-slate-900 dark:text-slate-100">
                  {detailLead.resume_profile_name ?? "—"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                  Role
                </dt>
                <dd className="mt-0.5 text-slate-900 dark:text-slate-100">
                  {detailLead.primary_role ?? "—"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                  Salary range
                </dt>
                <dd className="mt-0.5 text-slate-900 dark:text-slate-100">
                  {detailLead.salary_range ?? "—"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                  Rounds
                </dt>
                <dd className="mt-0.5 tabular-nums text-slate-900 dark:text-slate-100">
                  {detailLead.interview_count}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                  Lead arrived
                </dt>
                <dd className="mt-0.5 text-slate-900 dark:text-slate-100 whitespace-nowrap">
                  {detailLead.lead_arrival_date
                    ? formatDate(detailLead.lead_arrival_date)
                    : "—"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                  Last activity
                </dt>
                <dd className="mt-0.5 text-slate-900 dark:text-slate-100 whitespace-nowrap">
                  {detailLead.last_interview_date
                    ? formatDate(detailLead.last_interview_date)
                    : "—"}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                  Team Notes
                </dt>
                <dd className="mt-0.5 text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                  {detailLead.lead_notes?.trim() ? detailLead.lead_notes : "—"}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                  BD Notes
                </dt>
                <dd className="mt-0.5 text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                  {detailLead.bd_notes?.trim() ? detailLead.bd_notes : "—"}
                </dd>
              </div>
            </dl>
            {detailLead.first_interview_id ? (
              <div className="pt-2 border-t border-slate-100 dark:border-white/[0.06]">
                <Link
                  href={`/interviews?id=${detailLead.first_interview_id}`}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                >
                  <ExternalLink size={14} className="shrink-0" aria-hidden />
                  Open interviews for this lead
                </Link>
              </div>
            ) : null}
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setDetailLead(null)}
                className={buttonSecondary}
              >
                Close
              </button>
            </div>
          </div>
        ) : null}
      </Modal>

      <DeleteConfirmModal
        open={deleteLead !== null}
        onClose={() => !deleteSubmitting && setDeleteLead(null)}
        onConfirm={() => void handleConfirmDeleteLead()}
        isDeleting={deleteSubmitting}
        title="Delete lead"
        description="All interview rounds in this pipeline will be removed. This cannot be undone."
        itemName={
          deleteLead?.company_name?.trim()
            ? deleteLead.company_name
            : "This lead"
        }
        itemDetail={
          deleteLead
            ? `${deleteLead.interview_count} round${deleteLead.interview_count === 1 ? "" : "s"} in this thread`
            : undefined
        }
      />
    </div>
  );
}
