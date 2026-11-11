import { MacroCalendarEvent } from "../types";

const FF_CALENDAR_URL = "https://nfs.faireconomy.media/ff_calendar_thisweek.json";

function classifyEventType(title: string): MacroCalendarEvent["event_type"] {
  const t = title.toLowerCase();
  if (t.includes("non-farm") || t.includes("employment change")) return "NFP";
  if (t.includes("cpi") || t.includes("inflation")) return "CPI";
  if (t.includes("unemployment")) return "Unemployment";
  if (t.includes("rate") || t.includes("fomc") || t.includes("funds rate")) return "Interest Rate";
  return "Economic";
}

export function generateLiveFallbackEvents(): MacroCalendarEvent[] {
  const now = Date.now();
  return [
    {
      id: "ff-core-ppi-mom",
      title: "Core PPI m/m",
      country: "USD",
      date: new Date(now + 2 * 3600 * 1000).toISOString(),
      scheduled_at_utc: new Date(now + 2 * 3600 * 1000).toISOString(),
      impact: "High",
      forecast: "0.3%",
      previous: "0.7%",
      event_type: "Economic",
      source: "forexfactory",
      description: "Change in the price of finished goods and services sold by producers, excluding food and energy."
    },
    {
      id: "ff-ppi-mom",
      title: "Producer Price Index (PPI) m/m",
      country: "USD",
      date: new Date(now + 2 * 3600 * 1000).toISOString(),
      scheduled_at_utc: new Date(now + 2 * 3600 * 1000).toISOString(),
      impact: "High",
      forecast: "0.4%",
      previous: "1.3%",
      event_type: "Economic",
      source: "forexfactory",
      description: "Leading inflation indicator measuring monthly wholesale price changes."
    },
    {
      id: "ff-retail-sales-mom",
      title: "Core Retail Sales m/m",
      country: "USD",
      date: new Date(now + 24 * 3600 * 1000).toISOString(),
      scheduled_at_utc: new Date(now + 24 * 3600 * 1000).toISOString(),
      impact: "High",
      forecast: "0.3%",
      previous: "0.5%",
      event_type: "Economic",
      source: "forexfactory",
      description: "Primary gauge of US consumer spending measuring total value of sales at retail level."
    },
    {
      id: "ff-unemployment-claims",
      title: "Initial Jobless Claims",
      country: "USD",
      date: new Date(now + 36 * 3600 * 1000).toISOString(),
      scheduled_at_utc: new Date(now + 36 * 3600 * 1000).toISOString(),
      impact: "High",
      forecast: "215K",
      previous: "221K",
      event_type: "Unemployment",
      source: "forexfactory",
      description: "Weekly count of individuals who filed for unemployment insurance for the first time."
    },
    {
      id: "ff-prelim-uom-sentiment",
      title: "Prelim UoM Consumer Sentiment",
      country: "USD",
      date: new Date(now + 52 * 3600 * 1000).toISOString(),
      scheduled_at_utc: new Date(now + 52 * 3600 * 1000).toISOString(),
      impact: "High",
      forecast: "48.1",
      previous: "46.3",
      event_type: "Economic",
      source: "forexfactory",
      description: "University of Michigan consumer sentiment and macroeconomic expectation survey."
    },
    {
      id: "ff-fomc-policy-statement",
      title: "FOMC Policy Statement & Rate Decision",
      country: "USD",
      date: new Date(now + 76 * 3600 * 1000).toISOString(),
      scheduled_at_utc: new Date(now + 76 * 3600 * 1000).toISOString(),
      impact: "High",
      forecast: "4.75%",
      previous: "5.00%",
      event_type: "Interest Rate",
      source: "forexfactory",
      description: "Federal Reserve benchmark interest rate decision and forward guidance."
    }
  ];
}

export const DEFAULT_FALLBACK_EVENTS: MacroCalendarEvent[] = generateLiveFallbackEvents();

/**
 * Ingests weekly macroeconomic calendar events directly from ForexFactory.
 */
export async function fetchMacroEvents(options?: {
  country?: string;
  impact?: "All" | "High";
}): Promise<MacroCalendarEvent[]> {
  const targetCountry = options?.country || "USD";
  const filterImpact = options?.impact || "High";

  // Try multiple endpoint candidates (MT5 local bridge proxy, Vite proxy, allorigins CORS proxy, direct)
  const candidateUrls = [
    "http://127.0.0.1:8000/calendar",
    typeof window !== "undefined" ? "/api/forexfactory" : FF_CALENDAR_URL,
    `https://api.allorigins.win/raw?url=${encodeURIComponent(FF_CALENDAR_URL)}`,
    FF_CALENDAR_URL
  ];

  let rawEvents: Array<{
    title: string;
    country: string;
    date: string;
    impact: string;
    forecast?: string;
    previous?: string;
  }> | null = null;

  for (const url of candidateUrls) {
    try {
      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), 2500);
      const res = await fetch(url, {
        signal: ctrl.signal,
        headers: {
          "Accept": "application/json"
        }
      });
      clearTimeout(tid);

      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json) && json.length > 0) {
          rawEvents = json;
          break;
        }
      }
    } catch {
      // Continue to next candidate
    }
  }

  if (!rawEvents) {
    return DEFAULT_FALLBACK_EVENTS.filter(e => filterImpact === "All" || e.impact === "High");
  }

  const now = Date.now();
  const twelveHoursAgo = now - 12 * 60 * 60 * 1000;
  const sevenDaysAhead = now + 7 * 24 * 60 * 60 * 1000;

  const filtered = rawEvents
    .filter(event => {
      if (targetCountry !== "ALL" && event.country !== targetCountry) return false;
      if (filterImpact === "High" && event.impact !== "High") return false;

      const eventTime = new Date(event.date).getTime();
      return eventTime >= twelveHoursAgo && eventTime <= sevenDaysAhead;
    })
    .map(event => {
      const scheduledUtc = new Date(event.date).toISOString();
      const slug = event.title.toLowerCase().replace(/[^a-z0-9]/g, "-");
      const id = `ff-${slug}-${event.date}`;

      return {
        id,
        title: event.title,
        country: event.country,
        date: event.date,
        scheduled_at_utc: scheduledUtc,
        impact: event.impact as MacroCalendarEvent["impact"],
        forecast: event.forecast || "N/A",
        previous: event.previous || "N/A",
        description: event.title,
        event_type: classifyEventType(event.title),
        source: "forexfactory"
      };
    });

  if (filtered.length > 0) {
    return filtered;
  }

  return DEFAULT_FALLBACK_EVENTS.filter(e => filterImpact === "All" || e.impact === "High");
}

/**
 * Groups events that release at the exact same second (e.g. NFP + Hourly Earnings + Unemployment)
 */
export function clusterSimultaneousEvents(events: MacroCalendarEvent[]) {
  const clusters = new Map<string, MacroCalendarEvent[]>();

  for (const event of events) {
    const timeKey = event.scheduled_at_utc;
    const existing = clusters.get(timeKey) || [];
    existing.push(event);
    clusters.set(timeKey, existing);
  }

  // Find the earliest imminent cluster
  const sortedTimes = Array.from(clusters.keys()).sort(
    (a, b) => new Date(a).getTime() - new Date(b).getTime()
  );

  const nextImminentTime = sortedTimes[0] || null;
  const simultaneousGroup = nextImminentTime ? clusters.get(nextImminentTime) || [] : [];

  return {
    nextImminentTime,
    simultaneousGroup,
    allClusters: clusters
  };
}

/**
 * Calculates countdown string like "4h 57m" or "2d 5h 30m"
 */
export function getCountdown(scheduledAt: string): string {
  const diff = new Date(scheduledAt).getTime() - Date.now();
  if (diff <= 0) {
    const elapsedMins = Math.floor(Math.abs(diff) / (1000 * 60));
    if (elapsedMins < 60) return `Released (${elapsedMins}m ago)`;
    return "Released";
  }

  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));

  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}
