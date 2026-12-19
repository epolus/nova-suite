/* SPDX-License-Identifier: AGPL-3.0-only */
import { useTranslations } from 'use-intl';
import Card from '../../components/Card';
import type { Change, ChangeTask } from '@/api/client';

const STAGES = ['request', 'assessment', 'approval', 'planning', 'implementation', 'review'] as const;

export function ChangeProgress({
  change,
  tasks,
  hideAssessmentAndApproval,
}: {
  change: Change;
  tasks: ChangeTask[];
  hideAssessmentAndApproval: boolean;
}) {
  const t = useTranslations('pages.changes');
  const steps = STAGES.filter((stage) => !(hideAssessmentAndApproval && (stage === 'assessment' || stage === 'approval')));
  const cancelled = change.status === 'cancelled';
  const rejected = change.status === 'rejected';
  const closed = change.status === 'closed';
  const displayStage = change.status === 'approved' && change.stage === 'request' ? 'planning' : change.stage;
  const rawIndex = steps.indexOf(displayStage as (typeof steps)[number]);
  const index = closed ? steps.length - 1 : rawIndex >= 0 ? rawIndex : 0;
  const offRamp = cancelled || rejected;
  const percent = offRamp ? 0 : closed ? 100 : (index / Math.max(steps.length - 1, 1)) * 100;
  const currentPhase = change.stage === 'assessment' || change.stage === 'planning' || change.stage === 'implementation' || change.stage === 'review'
    ? change.stage
    : change.status === 'approved'
      ? 'planning'
      : null;
  const phaseTasks = currentPhase ? tasks.filter((task) => task.phase === currentPhase) : [];
  const closedTasks = phaseTasks.filter((task) => task.status === 'closed' || task.status === 'cancelled').length;

  return (
    <Card className="mb-4">
      <div className="flex items-baseline justify-between gap-3 mb-4">
        <h3 className="text-sm font-semibold text-gray-900">{t('processProgress')}</h3>
        <p className="text-xs text-gray-500">
          {cancelled
            ? t('processCancelled')
            : rejected
              ? t('processRejected')
              : phaseTasks.length > 0
                ? t('processTasks', { closed: closedTasks, total: phaseTasks.length })
                : t('processStep', { current: index + 1, total: steps.length })}
        </p>
      </div>
      <div
        role="progressbar"
        aria-valuemin={1}
        aria-valuemax={steps.length}
        aria-valuenow={offRamp ? 0 : index + 1}
        aria-valuetext={cancelled ? t('processCancelled') : rejected ? t('processRejected') : t(`stages.${displayStage}`)}
      >
        <div className="relative">
          <div className="absolute top-3 left-[8%] right-[8%] h-1.5 rounded-full bg-gray-100" aria-hidden>
            <div
              className={`h-full rounded-full transition-all duration-500 ${offRamp ? 'bg-rose-500' : 'bg-primary'}`}
              style={{ width: `${percent}%` }}
            />
          </div>
          <ol className="relative grid" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
            {steps.map((step, stepIndex) => {
              const done = !offRamp && (closed || stepIndex < index);
              const active = !offRamp && !closed && stepIndex === index;
              const failed = offRamp && stepIndex === 0;
              return (
                <li key={step} className="flex flex-col items-center text-center">
                  <span
                    className={`relative z-10 flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-semibold ${
                      failed
                        ? 'bg-rose-600 text-white ring-4 ring-rose-100'
                        : done || active
                          ? 'bg-primary text-primary-foreground'
                          : 'border border-gray-300 bg-white text-gray-400'
                    } ${active ? 'ring-4 ring-primary/20' : ''}`}
                  >
                    {stepIndex + 1}
                  </span>
                  <span
                    className={`mt-2 px-1 text-[11px] leading-tight ${
                      failed
                        ? 'font-semibold text-rose-700'
                        : active
                          ? 'font-semibold text-primary'
                          : done
                            ? 'text-gray-700'
                            : 'text-gray-400'
                    }`}
                  >
                    {t(`stages.${step}`)}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      </div>
      {cancelled && <p className="mt-3 text-xs text-rose-700">{t('processCancelled')}</p>}
      {rejected && <p className="mt-3 text-xs text-rose-700">{t('processRejected')}</p>}
    </Card>
  );
}
