import { useSearchParams } from 'react-router-dom';
import { EngineSettings } from '../components/settings/engine-settings';
import { GeneralSettings } from '../components/settings/general-settings';
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '../components/ui/tabs';
import { usePageAnalytics } from '../hooks/use-analytics';

const SETTINGS_TABS = ['general', 'engine'] as const;

type SettingsTab = (typeof SETTINGS_TABS)[number];

function settingsTab(requested: string | null): SettingsTab {
  return SETTINGS_TABS.find(tab => tab === requested) ?? 'general';
}

export default function SettingsPage() {
  usePageAnalytics('settings');
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = settingsTab(searchParams.get('tab'));

  return (
    <Tabs
      value={tab}
      onValueChange={next => setSearchParams({ tab: next }, { replace: true })}
      className="flex h-full flex-col"
    >
      <header className="border-b px-6 pt-6">
        <h1 className="text-title font-semibold">Settings</h1>
        <TabsList className="mt-2">
          <TabsTrigger value="general">General</TabsTrigger>
          <TabsTrigger value="engine">Engine</TabsTrigger>
        </TabsList>
      </header>

      <div className="flex-1 overflow-auto">
        <div className="max-w-3xl px-6 py-8">
          <TabsContent value="general">
            <GeneralSettings />
          </TabsContent>
          <TabsContent value="engine">
            <EngineSettings />
          </TabsContent>
        </div>
      </div>
    </Tabs>
  );
}
