/* SPDX-License-Identifier: AGPL-3.0-only */
import type { Dispatch, SetStateAction } from 'react';
import type { CI, Problem } from '@/api/client';
import type { AssignmentGroupItem } from '@/api/client';
import Badge from '../../components/Badge';
import { RecordHeader } from '../../components/RecordHeader';
import { Button } from '../../components/ui/button';
import { useTranslations } from 'use-intl';
import { ProblemSummaryCard } from './ProblemSummaryCard';
import type { ProblemFormState } from './useProblemDetail';

export function ProblemDetailHeader({
  isNew,
  problem,
  form,
  setForm,
  groups,
  ciItems,
  inputCls,
  selectCls,
  saving,
  onSave,
  onBack,
  prevId,
  nextId,
  onGoTo,
}: {
  isNew: boolean;
  problem: Problem | null;
  form: ProblemFormState;
  setForm: Dispatch<SetStateAction<ProblemFormState>>;
  groups: AssignmentGroupItem[];
  ciItems: CI[];
  inputCls: string;
  selectCls: string;
  saving: boolean;
  onSave: () => void;
  onBack: () => void;
  prevId: string | null;
  nextId: string | null;
  onGoTo: (id: string) => void;
}) {
  const tProblems = useTranslations('pages.problems');
  const tActions = useTranslations('common.actions');
  const tMaster = useTranslations('common.masterData');
  const tRecords = useTranslations('common.records');
  const title = isNew ? tProblems('newProblem') : (form.title || problem?.title || tProblems('title'));

  return (
    <RecordHeader
      onBack={onBack}
      backLabel={tProblems('backToList')}
      eyebrow={tRecords('problem')}
      number={isNew ? null : problem?.number}
      title={title}
      meta={problem ? (
        <>
          <Badge value={problem.status} />
          <Badge value={problem.priority} />
        </>
      ) : undefined}
      details={
        <ProblemSummaryCard
          form={form}
          setForm={setForm}
          problem={problem}
          groups={groups}
          ciItems={ciItems}
          inputCls={inputCls}
          selectCls={selectCls}
        />
      }
      primary={
        <Button onClick={onSave} disabled={saving || !form.title || !form.assignment_group_id}>
          {saving ? tActions('saving') : isNew ? tProblems('createProblem') : tMaster('saveChanges')}
        </Button>
      }
      icons={
        <>
          <Button variant="outline" size="icon" onClick={() => prevId && onGoTo(prevId)} disabled={!prevId || isNew} title={tProblems('previousRecord')} aria-label={tProblems('previousRecord')}>&#8592;</Button>
          <Button variant="outline" size="icon" onClick={() => nextId && onGoTo(nextId)} disabled={!nextId || isNew} title={tProblems('nextRecord')} aria-label={tProblems('nextRecord')}>&#8594;</Button>
        </>
      }
    />
  );
}
