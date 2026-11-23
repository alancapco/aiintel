import { AppShell } from "@/components/app-shell/AppShell";
import { CommandCenter } from "@/components/dashboard/CommandCenter";
import { getTrendRadarFeed } from "@/lib/trendradar";
import { getTrendRadarSettings } from "@/lib/trendradar-settings.server";

export default function HomePage() {
  const settings = getTrendRadarSettings();
  return (
    <AppShell>
      <CommandCenter trendRadar={getTrendRadarFeed()} ingestionEngine={settings.ingestionEngine} />
    </AppShell>
  );
}
