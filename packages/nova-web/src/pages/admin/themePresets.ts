/* SPDX-License-Identifier: AGPL-3.0-only */

/** Color keys a preset may overwrite (identity / logo / currency are left alone). */
export const THEME_PRESET_COLOR_KEYS = [
  'primary_color',
  'sidebar_bg',
  'sidebar_active_bg',
  'content_bg',
  'login_bg_from',
  'login_bg_to',
  'dark_content_bg',
  'dark_surface_bg',
  'dark_muted_bg',
  'dark_border_color',
  'dark_text_primary',
  'dark_text_muted',
] as const;

export type ThemePresetColorKey = (typeof THEME_PRESET_COLOR_KEYS)[number];

export type ThemePresetColors = Record<ThemePresetColorKey, string>;

export type ThemePresetId = 'nova' | 'ocean' | 'mist' | 'sunset' | 'slate';

export interface ThemePreset {
  id: ThemePresetId;
  /** i18n key under pages.admin.theming.presets.* */
  labelKey: ThemePresetId;
  colors: ThemePresetColors;
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'nova',
    labelKey: 'nova',
    colors: {
      primary_color: '#4f46e5',
      sidebar_bg: '#0f172a',
      sidebar_active_bg: '#4f46e5',
      content_bg: '#f1f5f9',
      login_bg_from: '#0f172a',
      login_bg_to: '#1e1b4b',
      dark_content_bg: '#0b1220',
      dark_surface_bg: '#1e293b',
      dark_muted_bg: '#111827',
      dark_border_color: '#64748b',
      dark_text_primary: '#f1f5f9',
      dark_text_muted: '#94a3b8',
    },
  },
  {
    id: 'ocean',
    labelKey: 'ocean',
    colors: {
      primary_color: '#0d9488',
      sidebar_bg: '#0f172a',
      sidebar_active_bg: '#0d9488',
      content_bg: '#f0f9ff',
      login_bg_from: '#0c4a6e',
      login_bg_to: '#134e4a',
      dark_content_bg: '#0a1628',
      dark_surface_bg: '#1a3348',
      dark_muted_bg: '#0f1c2c',
      dark_border_color: '#4a6a82',
      dark_text_primary: '#e8f4fc',
      dark_text_muted: '#9fb6c9',
    },
  },
  {
    id: 'mist',
    labelKey: 'mist',
    colors: {
      primary_color: '#818cf8',
      sidebar_bg: '#222836',
      sidebar_active_bg: '#818cf8',
      content_bg: '#f5f6fa',
      login_bg_from: '#222836',
      login_bg_to: '#2f3748',
      dark_content_bg: '#14171e',
      dark_surface_bg: '#222836',
      dark_muted_bg: '#191c24',
      dark_border_color: '#5b6478',
      dark_text_primary: '#eef1f7',
      dark_text_muted: '#a8b0c2',
    },
  },
  {
    id: 'sunset',
    labelKey: 'sunset',
    colors: {
      primary_color: '#ea580c',
      sidebar_bg: '#1c1917',
      sidebar_active_bg: '#ea580c',
      content_bg: '#fafaf9',
      login_bg_from: '#7c2d12',
      login_bg_to: '#1c1917',
      dark_content_bg: '#12100e',
      dark_surface_bg: '#2a2522',
      dark_muted_bg: '#1a1715',
      dark_border_color: '#6b635c',
      dark_text_primary: '#fafaf9',
      dark_text_muted: '#a8a29e',
    },
  },
  {
    id: 'slate',
    labelKey: 'slate',
    colors: {
      primary_color: '#475569',
      sidebar_bg: '#0f172a',
      sidebar_active_bg: '#334155',
      content_bg: '#e2e8f0',
      login_bg_from: '#0f172a',
      login_bg_to: '#334155',
      dark_content_bg: '#020617',
      dark_surface_bg: '#1e293b',
      dark_muted_bg: '#0f172a',
      dark_border_color: '#64748b',
      dark_text_primary: '#f8fafc',
      dark_text_muted: '#94a3b8',
    },
  },
];
