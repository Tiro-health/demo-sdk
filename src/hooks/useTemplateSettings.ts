import { useSyncExternalStore } from 'react';
import type { DemoType } from '@/lib/demoRegistry';
import { TEMPLATE_REGISTRY } from '@/lib/templateRegistry';

const SETTINGS_STORAGE_KEY = 'demo:template-settings';
const SETTINGS_EVENT = 'demo:template-settings-changed';

interface DemoTemplateSettings {
  defaultId: string;
  enabledIds: string[];
  // Template ids this browser has seen. Templates added to the registry later
  // are not in here, so they can be switched on automatically.
  knownIds: string[];
}

type TemplateSettings = Record<DemoType, DemoTemplateSettings>;

function getDefaultDemoSettings(demoType: DemoType): DemoTemplateSettings {
  const ids = TEMPLATE_REGISTRY[demoType].map((t) => t.id);
  return { defaultId: ids[0], enabledIds: ids, knownIds: ids };
}

function getDefaultSettings(): TemplateSettings {
  return {
    pacs: getDefaultDemoSettings('pacs'),
    lis: getDefaultDemoSettings('lis'),
    ehr: getDefaultDemoSettings('ehr'),
  };
}

// Merge stored settings with the current registry: templates added since the
// settings were saved are enabled, and if one of them is the registry's first
// (default) template, it becomes the default.
function mergeDemoSettings(
  demoType: DemoType,
  stored: Partial<DemoTemplateSettings> | undefined
): DemoTemplateSettings {
  const defaults = getDefaultDemoSettings(demoType);
  if (!stored || !Array.isArray(stored.enabledIds)) return defaults;

  const registryIds = defaults.knownIds;
  // Settings saved before knownIds existed: treat the enabled templates as known
  const knownIds = Array.isArray(stored.knownIds) ? stored.knownIds : stored.enabledIds;
  const newIds = registryIds.filter((id) => !knownIds.includes(id));

  const enabledIds = [...stored.enabledIds.filter((id) => registryIds.includes(id)), ...newIds];
  let defaultId = stored.defaultId && registryIds.includes(stored.defaultId) ? stored.defaultId : defaults.defaultId;
  if (newIds.includes(defaults.defaultId)) defaultId = defaults.defaultId;
  if (!enabledIds.includes(defaultId)) enabledIds.unshift(defaultId);

  return { defaultId, enabledIds, knownIds: registryIds };
}

// Cached snapshot — useSyncExternalStore requires a stable reference
// so that Object.is comparisons don't trigger spurious re-renders.
let cachedSettings: TemplateSettings | null = null;

function readSettings(): TemplateSettings {
  if (cachedSettings !== null) return cachedSettings;
  if (typeof window === 'undefined') return getDefaultSettings();
  try {
    const stored = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!stored) {
      cachedSettings = getDefaultSettings();
    } else {
      const parsed = JSON.parse(stored) as Partial<Record<DemoType, Partial<DemoTemplateSettings>>>;
      cachedSettings = {
        pacs: mergeDemoSettings('pacs', parsed.pacs),
        lis: mergeDemoSettings('lis', parsed.lis),
        ehr: mergeDemoSettings('ehr', parsed.ehr),
      };
    }
  } catch {
    cachedSettings = getDefaultSettings();
  }
  return cachedSettings;
}

function subscribe(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const invalidate = () => { cachedSettings = null; onStoreChange(); };
  const onStorage = (event: StorageEvent) => {
    if (event.key === SETTINGS_STORAGE_KEY) invalidate();
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(SETTINGS_EVENT, invalidate);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(SETTINGS_EVENT, invalidate);
  };
}

function saveSettings(settings: TemplateSettings): void {
  if (typeof window === 'undefined') return;
  cachedSettings = settings;
  window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  window.dispatchEvent(new Event(SETTINGS_EVENT));
}

export function setDemoTemplateDefault(demoType: DemoType, templateId: string): void {
  const settings = readSettings();
  settings[demoType].defaultId = templateId;
  if (!settings[demoType].enabledIds.includes(templateId)) {
    settings[demoType].enabledIds.push(templateId);
  }
  saveSettings(settings);
}

export function toggleDemoTemplate(demoType: DemoType, templateId: string, enabled: boolean): void {
  const settings = readSettings();
  const demo = settings[demoType];
  if (enabled) {
    if (!demo.enabledIds.includes(templateId)) {
      demo.enabledIds = [...demo.enabledIds, templateId];
    }
  } else {
    demo.enabledIds = demo.enabledIds.filter((id) => id !== templateId);
    // If the disabled template was the default, pick the first remaining enabled one
    if (demo.defaultId === templateId) {
      const remaining = TEMPLATE_REGISTRY[demoType].filter((t) => demo.enabledIds.includes(t.id));
      demo.defaultId = remaining[0]?.id ?? TEMPLATE_REGISTRY[demoType][0].id;
    }
  }
  saveSettings(settings);
}

export function resetDemoTemplateSettings(demoType: DemoType): void {
  const settings = readSettings();
  settings[demoType] = getDefaultDemoSettings(demoType);
  saveSettings(settings);
}

export function useTemplateSettings(demoType: DemoType) {
  const allSettings = useSyncExternalStore(subscribe, readSettings, getDefaultSettings);
  const demoSettings = allSettings[demoType];
  const allTemplates = TEMPLATE_REGISTRY[demoType];

  const enabledTemplates = allTemplates.filter((t) => demoSettings.enabledIds.includes(t.id));
  const defaultTemplateId = demoSettings.defaultId;
  const defaultTemplate = allTemplates.find((t) => t.id === defaultTemplateId) ?? enabledTemplates[0];

  return { enabledTemplates, defaultTemplateId, defaultTemplate };
}
