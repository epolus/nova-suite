/* SPDX-License-Identifier: AGPL-3.0-only */
import { Suspense, lazy, type Ref } from 'react';
import type { UnifiedAutomationDesignerHandle } from '../../components/workflow/UnifiedAutomationDesigner';

const UnifiedAutomationDesigner = lazy(() => import('../../components/workflow/UnifiedAutomationDesigner'));

export function WorkflowEditorCanvas({
  mounted,
  designerKey,
  designerRef,
  initialConfigJson,
  onApply,
  onPersist,
}: {
  mounted: boolean;
  designerKey: string;
  designerRef: Ref<UnifiedAutomationDesignerHandle>;
  initialConfigJson: string;
  onApply: (cfg: Record<string, unknown>) => void;
  onPersist: (cfg: Record<string, unknown>) => Promise<boolean>;
}) {
  return (
    <div className="min-h-[420px] xl:min-h-0 xl:h-full">
      {mounted ? (
        <Suspense fallback={null}>
          <UnifiedAutomationDesigner
            key={designerKey}
            ref={designerRef}
            fillAvailableSpace
            initialConfigJson={initialConfigJson}
            onApply={onApply}
            onPersist={onPersist}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
