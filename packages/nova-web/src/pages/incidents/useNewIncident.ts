/* SPDX-License-Identifier: AGPL-3.0-only */
import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router';
import {
  incidents as incidentsApi,
  knowledge as knowledgeApi,
  problems as problemsApi,
  admin as adminApi,
  cmdb as cmdbApi,
} from '../../api/client';
import type {
  UserListItem,
  AssignmentGroupItem,
  CI,
  ServiceListItem,
  Problem,
  SimilarIncident,
  KnowledgeSuggestion,
  KnownErrorSuggestion,
  IncidentCategory,
} from '../../api/client';
import { loadUsersWithSelected } from '../../utils/mergeUsers';
import { useAuth } from '../../context/AuthContext';
import { isAgentRole } from '../../utils/roles';
import { useUnsavedChangesGuard } from '../../hooks/useUnsavedChangesGuard';
import {
  buildNewIncidentBaseline,
  hasNewIncidentFormChanges,
  type NewIncidentFormState,
} from './incidentDetailFields';
import { leafCategoryId } from './incidentClassification';

export function useNewIncident(tIncidents: (key: string) => string) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const isEss = !isAgentRole(user?.roles);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [impact, setImpact] = useState('medium');
  const [urgency, setUrgency] = useState('medium');
  const [callerId, setCallerId] = useState('');
  const [contactInfo, setContactInfo] = useState('');
  const [assignmentGroupId, setAssignmentGroupId] = useState('');
  const [assignedTo, setAssignedTo] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [configItemId, setConfigItemId] = useState('');
  const [category, setCategory] = useState('');
  const [subcategory, setSubcategory] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [rootCategoryId, setRootCategoryId] = useState('');
  const [subcategoryId, setSubcategoryId] = useState('');
  const [relatedProblemId, setRelatedProblemId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [similarIncidents, setSimilarIncidents] = useState<SimilarIncident[]>([]);
  const [kbSuggestions, setKbSuggestions] = useState<KnowledgeSuggestion[]>([]);
  const [knownErrors, setKnownErrors] = useState<KnownErrorSuggestion[]>([]);
  const [loadingSidebar, setLoadingSidebar] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [users, setUsers] = useState<UserListItem[]>([]);
  const [assigneeUsers, setAssigneeUsers] = useState<UserListItem[]>([]);
  const [assignmentGroups, setAssignmentGroups] = useState<AssignmentGroupItem[]>([]);
  const [services, setServices] = useState<ServiceListItem[]>([]);
  const [cis, setCis] = useState<CI[]>([]);
  const [problems, setProblems] = useState<Problem[]>([]);
  const [incidentCategories, setIncidentCategories] = useState<IncidentCategory[]>([]);
  const [customFields, setCustomFields] = useState<Record<string, unknown>>({});
  const [openedVia, setOpenedVia] = useState<'phone' | 'walk_in' | 'email' | 'ess'>('phone');
  const [templateId, setTemplateId] = useState('');
  const [templates, setTemplates] = useState<Array<{
    id: string;
    name: string;
    title?: string | null;
    description?: string | null;
    impact?: string | null;
    urgency?: string | null;
    category_id?: string | null;
    service_id?: string | null;
    configuration_item_id?: string | null;
    assignment_group_id?: string | null;
    opened_via?: string | null;
  }>>([]);

  const applyTemplate = useCallback((id: string) => {
    setTemplateId(id);
    const tpl = templates.find((row) => row.id === id);
    if (!tpl) return;
    if (tpl.title) setTitle(tpl.title);
    if (tpl.description) setDescription(tpl.description);
    if (tpl.impact) setImpact(tpl.impact);
    if (tpl.urgency) setUrgency(tpl.urgency);
    if (tpl.assignment_group_id) setAssignmentGroupId(tpl.assignment_group_id);
    if (tpl.service_id) setServiceId(tpl.service_id);
    if (tpl.configuration_item_id) setConfigItemId(tpl.configuration_item_id);
    if (tpl.category_id) setCategoryId(tpl.category_id);
    if (tpl.opened_via && ['phone', 'walk_in', 'email', 'ess'].includes(tpl.opened_via)) {
      setOpenedVia(tpl.opened_via as 'phone' | 'walk_in' | 'email' | 'ess');
    }
  }, [templates]);

  const setCategorySelection = useCallback((rootId: string, childId: string) => {
    setRootCategoryId(rootId);
    setSubcategoryId(childId);
    setCategoryId(leafCategoryId(rootId, childId) || '');
  }, []);

  useEffect(() => {
    if (!user) return;
    loadUsersWithSelected(incidentsApi.callers, { ids: callerId ? [callerId] : [], limit: 20 }).then(setUsers).catch(() => {
      setUsers([{
        id: user.id,
        email: user.email,
        display_name: user.display_name,
        user_id: null,
        roles: user.roles || [],
      }]);
    });
  }, [user, callerId]);

  useEffect(() => {
    if (!user || isEss) return;
    adminApi.assignmentGroups().then((res) => setAssignmentGroups(res.assignment_groups)).catch(() => {});
    incidentsApi.services().then((res) => setServices(res.services)).catch(() => {});
    cmdbApi.items({ status: 'installed' }, 1, 100).then((res) => setCis(res.items)).catch(() => {});
    problemsApi.list({}, 1, 100).then((res) => setProblems(res.problems)).catch(() => {});
    incidentsApi.categories().then((res) => setIncidentCategories(res.categories)).catch(() => {});
    incidentsApi.templates().then((res) => setTemplates(res.templates)).catch(() => {});
    loadUsersWithSelected(incidentsApi.callers, { ids: assignedTo ? [assignedTo] : [], limit: 20 })
      .then(setAssigneeUsers)
      .catch(() => setAssigneeUsers([]));
  }, [user, isEss, assignedTo]);

  if (user && !callerId) {
    setCallerId(user.id);
  }

  const selectedCaller = users.find((u) => u.id === callerId);
  const searchCallers = useCallback((q: string) => {
    loadUsersWithSelected(incidentsApi.callers, { q, ids: callerId ? [callerId] : [], limit: 20 })
      .then(setUsers)
      .catch(() => {});
  }, [callerId]);
  const groupMembers = useMemo(() => {
    if (!assignmentGroupId) return assigneeUsers;
    const group = assignmentGroups.find((g) => g.id === assignmentGroupId);
    if (!group || !group.members.length) return assigneeUsers;
    return group.members.map((member) => ({
      id: member.id,
      display_name: member.display_name,
      email: '',
      user_id: null,
      roles: [],
    }));
  }, [assignmentGroupId, assignmentGroups, assigneeUsers]);

  const formSnapshot = useMemo<NewIncidentFormState>(() => ({
    title,
    description,
    impact,
    urgency,
    callerId,
    contactInfo,
    assignmentGroupId,
    assignedTo,
    serviceId,
    configItemId,
    category,
    subcategory,
    categoryId,
    relatedProblemId,
  }), [
    assignedTo,
    assignmentGroupId,
    callerId,
    category,
    categoryId,
    configItemId,
    contactInfo,
    description,
    impact,
    relatedProblemId,
    serviceId,
    subcategory,
    title,
    urgency,
  ]);

  const baseline = useMemo(
    () => buildNewIncidentBaseline(user?.id || ''),
    [user?.id],
  );

  const isFormDirty = useMemo(
    () =>
      hasNewIncidentFormChanges(formSnapshot, baseline) ||
      Object.keys(customFields).length > 0,
    [baseline, customFields, formSnapshot],
  );

  const saveRef = useRef<() => Promise<boolean>>(async () => false);

  const {
    dialogOpen: unsavedDialogOpen,
    saving: unsavedDialogSaving,
    guardNavigate,
    allowNextNavigation,
    stayOnPage,
    leaveWithoutSaving,
    saveAndLeave,
  } = useUnsavedChangesGuard({
    isDirty: isFormDirty,
    onSave: useCallback(() => saveRef.current(), []),
  });

  const sidebarText = (title + ' ' + description).trim();
  const [prevSidebarText, setPrevSidebarText] = useState(sidebarText);
  const [prevSidebarOpen, setPrevSidebarOpen] = useState(sidebarOpen);
  if (sidebarText !== prevSidebarText || sidebarOpen !== prevSidebarOpen) {
    setPrevSidebarText(sidebarText);
    setPrevSidebarOpen(sidebarOpen);
    if (sidebarOpen && !sidebarText) {
      setSimilarIncidents([]);
      setKbSuggestions([]);
    }
  }

  useEffect(() => {
    if (!sidebarOpen) return;
    const text = (title + ' ' + description).trim();
    if (!text) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      setLoadingSidebar(true);
      try {
        const [simRes, kbRes] = await Promise.all([
          incidentsApi.similarByText({ title, description, limit: 6 }),
          knowledgeApi.suggestionsByText({ title, description, category: isEss ? undefined : category, limit: 6 }),
        ]);
        setSimilarIncidents(simRes.incidents);
        setKbSuggestions(kbRes.articles);
      } catch {
        // silently ignore
      } finally {
        setLoadingSidebar(false);
      }
    }, 600);
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
  }, [title, description, sidebarOpen, category, isEss]);

  const knownErrorContext = sidebarOpen && (serviceId || configItemId)
    ? `${serviceId}|${configItemId}`
    : '';
  const [prevKnownErrorContext, setPrevKnownErrorContext] = useState(knownErrorContext);
  if (knownErrorContext !== prevKnownErrorContext) {
    setPrevKnownErrorContext(knownErrorContext);
    setKnownErrors([]);
  }

  useEffect(() => {
    if (!knownErrorContext) return;
    let cancelled = false;
    incidentsApi.knownErrorsByContext({
      configuration_item_id: configItemId || undefined,
      service_id: serviceId || undefined,
    })
      .then((res) => { if (!cancelled) setKnownErrors(res.known_errors); })
      .catch(() => { if (!cancelled) setKnownErrors([]); });
    return () => { cancelled = true; };
  }, [knownErrorContext, serviceId, configItemId]);

  const handleSubmit = useCallback(async (): Promise<boolean> => {
    setError('');
    if (!user) {
      setError(tIncidents('mustBeSignedIn'));
      return false;
    }
    if (!title.trim()) {
      setError(tIncidents('titleRequired'));
      return false;
    }
    if (!isEss && !assignmentGroupId && assignmentGroups.length === 0) {
      setError(tIncidents('assignmentGroupRequired'));
      return false;
    }
    setSubmitting(true);
    try {
      const createPayload = {
        title,
        description: description || undefined,
        impact: impact as 'low' | 'medium' | 'high',
        urgency: urgency as 'low' | 'medium' | 'high',
        caller_id: callerId || user.id,
        contact_info: contactInfo || undefined,
        custom_fields: customFields,
        ...(isEss
          ? {}
          : {
            assignment_group_id: assignmentGroupId || undefined,
            assigned_to: assignedTo || undefined,
            opened_via: openedVia,
            template_id: templateId || undefined,
            service_id: serviceId || undefined,
            configuration_item_id: configItemId || undefined,
            ...(categoryId
              ? { category_id: categoryId }
              : {
                category: category || undefined,
                subcategory: subcategory || undefined,
              }),
          }),
      };
      const res = isEss
        ? await incidentsApi.createEss(createPayload)
        : await incidentsApi.create(createPayload);
      if (!isEss && relatedProblemId) {
        await incidentsApi.relateProblem(res.id, relatedProblemId, 'related_to');
      }
      allowNextNavigation();
      navigate(`/incidents/${res.id}`);
      return true;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : tIncidents('createFailed'));
      return false;
    } finally {
      setSubmitting(false);
    }
  }, [
    allowNextNavigation,
    assignedTo,
    assignmentGroupId,
    assignmentGroups.length,
    callerId,
    category,
    categoryId,
    configItemId,
    contactInfo,
    customFields,
    description,
    impact,
    isEss,
    navigate,
    openedVia,
    relatedProblemId,
    serviceId,
    subcategory,
    templateId,
    title,
    tIncidents,
    urgency,
    user,
  ]);

  useEffect(() => {
    saveRef.current = handleSubmit;
  });

  return {
    isEss,
    title,
    setTitle,
    description,
    setDescription,
    impact,
    setImpact,
    urgency,
    setUrgency,
    callerId,
    setCallerId,
    contactInfo,
    setContactInfo,
    assignmentGroupId,
    setAssignmentGroupId,
    assignedTo,
    setAssignedTo,
    serviceId,
    setServiceId,
    configItemId,
    setConfigItemId,
    category,
    setCategory,
    subcategory,
    setSubcategory,
    categoryId,
    rootCategoryId,
    subcategoryId,
    setCategorySelection,
    incidentCategories,
    customFields,
    setCustomFields,
    relatedProblemId,
    setRelatedProblemId,
    submitting,
    error,
    sidebarOpen,
    setSidebarOpen,
    similarIncidents,
    kbSuggestions,
    knownErrors,
    loadingSidebar,
    users,
    searchCallers,
    assignmentGroups,
    services,
    cis,
    problems,
    selectedCaller,
    groupMembers,
    unsavedDialogOpen,
    unsavedDialogSaving,
    guardNavigate,
    stayOnPage,
    leaveWithoutSaving,
    saveAndLeave,
    handleSubmit,
    openedVia,
    setOpenedVia,
    templateId,
    setTemplateId: applyTemplate,
    templates,
  };
}
