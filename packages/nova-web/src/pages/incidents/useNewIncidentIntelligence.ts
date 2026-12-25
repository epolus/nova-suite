/* SPDX-License-Identifier: AGPL-3.0-only */
import { useEffect, useRef, useState } from 'react';
import { incidents as incidentsApi, knowledge as knowledgeApi } from '../../api/client';
import type { SimilarIncident, KnowledgeSuggestion, KnownErrorSuggestion } from '../../api/client';

export function useNewIncidentIntelligence({
  title,
  description,
  sidebarOpen,
  category,
  isEss,
  serviceId,
  configItemId,
}: {
  title: string;
  description: string;
  sidebarOpen: boolean;
  category: string;
  isEss: boolean;
  serviceId: string;
  configItemId: string;
}) {
  const [similarIncidents, setSimilarIncidents] = useState<SimilarIncident[]>([]);
  const [kbSuggestions, setKbSuggestions] = useState<KnowledgeSuggestion[]>([]);
  const [knownErrors, setKnownErrors] = useState<KnownErrorSuggestion[]>([]);
  const [loadingSidebar, setLoadingSidebar] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  return { similarIncidents, kbSuggestions, knownErrors, loadingSidebar };
}
