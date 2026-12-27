/* SPDX-License-Identifier: AGPL-3.0-only */
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { changes } from '../../api/client';
import type { ChangeType } from '../../api/client';
import Card from '../../components/Card';

const EMPTY_TYPE = {
  name: '',
  description: '',
  requires_cab_approval: true,
  requires_manager_approval: true,
  auto_approve: false,
};

type TypeDraft = typeof EMPTY_TYPE;

function draftFromType(typeItem: ChangeType): TypeDraft {
  return {
    name: typeItem.name,
    description: typeItem.description || '',
    requires_cab_approval: typeItem.requires_cab_approval,
    requires_manager_approval: typeItem.requires_manager_approval,
    auto_approve: typeItem.auto_approve,
  };
}

export function ChangeTypesAdminCard({
  types,
  onChanged,
}: {
  types: ChangeType[];
  onChanged: () => void;
}) {
  const tPage = useTranslations('pages.admin.changeAdmin');
  const [newType, setNewType] = useState<TypeDraft>(EMPTY_TYPE);
  const [editingTypeId, setEditingTypeId] = useState<string | null>(null);
  const [editType, setEditType] = useState<TypeDraft>(EMPTY_TYPE);
  const [typeError, setTypeError] = useState('');

  const saveType = async (id: string, draft: TypeDraft) => {
    if (!draft.name.trim()) {
      setTypeError(tPage('typeNameRequired'));
      return;
    }
    setTypeError('');
    try {
      await changes.updateType(id, {
        name: draft.name.trim(),
        description: draft.description.trim(),
        requires_cab_approval: draft.requires_cab_approval,
        requires_manager_approval: draft.requires_manager_approval,
        auto_approve: draft.auto_approve,
      });
      setEditingTypeId(null);
      onChanged();
    } catch (err: unknown) {
      setTypeError(err instanceof Error ? err.message : tPage('typeSaveFailed'));
    }
  };

  const createType = async () => {
    if (!newType.name.trim()) {
      setTypeError(tPage('typeNameRequired'));
      return;
    }
    setTypeError('');
    try {
      await changes.createType({
        ...newType,
        name: newType.name.trim(),
        description: newType.description.trim(),
      });
      setNewType(EMPTY_TYPE);
      onChanged();
    } catch (err: unknown) {
      setTypeError(err instanceof Error ? err.message : tPage('typeSaveFailed'));
    }
  };

  const setActive = async (id: string, isActive: boolean) => {
    setTypeError('');
    try {
      await changes.updateType(id, { is_active: isActive });
      onChanged();
    } catch (err: unknown) {
      setTypeError(err instanceof Error ? err.message : tPage('typeSaveFailed'));
    }
  };

  return (
    <Card>
      <h3 className="text-sm font-semibold text-gray-900 mb-3">{tPage('changeTypes')}</h3>
      {typeError && <p className="mb-3 text-sm text-red-700">{typeError}</p>}
      <div className="space-y-2 mb-4">
        {types.map((typeItem) => (
          <div key={typeItem.id} className="p-2 border rounded-lg">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-medium">
                  {typeItem.name}
                  {!typeItem.is_active && (
                    <span className="ml-2 text-xs font-normal text-gray-500">{tPage('typeInactive')}</span>
                  )}
                </p>
                <p className="text-xs text-gray-500">{typeItem.description || tPage('noDescription')}</p>
              </div>
              {editingTypeId !== typeItem.id && (
                <button
                  type="button"
                  className="text-xs text-primary"
                  onClick={() => {
                    setEditingTypeId(typeItem.id);
                    setEditType(draftFromType(typeItem));
                    setTypeError('');
                  }}
                >
                  {tPage('editType')}
                </button>
              )}
            </div>
            <label className="text-xs flex items-center gap-2 mt-1">
              <input
                type="checkbox"
                checked={typeItem.is_active}
                onChange={(e) => void setActive(typeItem.id, e.target.checked)}
              />
              {tPage('active')}
            </label>
            {editingTypeId === typeItem.id && (
              <div className="mt-3 space-y-2 border-t pt-3">
                <input
                  value={editType.name}
                  onChange={(e) => setEditType((p) => ({ ...p, name: e.target.value }))}
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                  placeholder={tPage('typeNamePlaceholder')}
                />
                <input
                  value={editType.description}
                  onChange={(e) => setEditType((p) => ({ ...p, description: e.target.value }))}
                  className="w-full px-3 py-2 border rounded-lg text-sm"
                  placeholder={tPage('descriptionPlaceholder')}
                />
                <div className="flex items-center gap-3 text-xs">
                  <label className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={editType.requires_cab_approval}
                      onChange={(e) => setEditType((p) => ({ ...p, requires_cab_approval: e.target.checked }))}
                    />
                    {tPage('cab')}
                  </label>
                  <label className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={editType.requires_manager_approval}
                      onChange={(e) => setEditType((p) => ({ ...p, requires_manager_approval: e.target.checked }))}
                    />
                    {tPage('manager')}
                  </label>
                  <label className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={editType.auto_approve}
                      onChange={(e) => setEditType((p) => ({ ...p, auto_approve: e.target.checked }))}
                    />
                    {tPage('autoApprove')}
                  </label>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="px-3 py-2 bg-primary text-primary-foreground rounded-lg text-sm"
                    onClick={() => void saveType(typeItem.id, editType)}
                  >
                    {tPage('saveType')}
                  </button>
                  <button
                    type="button"
                    className="px-3 py-2 border rounded-lg text-sm"
                    onClick={() => setEditingTypeId(null)}
                  >
                    {tPage('cancelEdit')}
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="space-y-2">
        <input
          value={newType.name}
          onChange={(e) => setNewType((p) => ({ ...p, name: e.target.value }))}
          className="w-full px-3 py-2 border rounded-lg text-sm"
          placeholder={tPage('typeNamePlaceholder')}
        />
        <input
          value={newType.description}
          onChange={(e) => setNewType((p) => ({ ...p, description: e.target.value }))}
          className="w-full px-3 py-2 border rounded-lg text-sm"
          placeholder={tPage('descriptionPlaceholder')}
        />
        <div className="flex items-center gap-3 text-xs">
          <label className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={newType.requires_cab_approval}
              onChange={(e) => setNewType((p) => ({ ...p, requires_cab_approval: e.target.checked }))}
            />
            {tPage('cab')}
          </label>
          <label className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={newType.requires_manager_approval}
              onChange={(e) => setNewType((p) => ({ ...p, requires_manager_approval: e.target.checked }))}
            />
            {tPage('manager')}
          </label>
          <label className="flex items-center gap-1">
            <input
              type="checkbox"
              checked={newType.auto_approve}
              onChange={(e) => setNewType((p) => ({ ...p, auto_approve: e.target.checked }))}
            />
            {tPage('autoApprove')}
          </label>
        </div>
        <button
          type="button"
          onClick={() => void createType()}
          className="px-3 py-2 bg-primary text-primary-foreground rounded-lg text-sm"
        >
          {tPage('addType')}
        </button>
      </div>
    </Card>
  );
}
