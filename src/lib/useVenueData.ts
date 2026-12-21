import { useCallback, useEffect, useState } from "react";
import type { Band, CommunityInfo, RegionsResponse, ReportInput, SpecialEvent, SubmitDanceInput, TagKind, Venue } from "../../shared/types";
import { api, ApiError } from "./api";
import { regionsFromVenues } from "./regions";

export function useVenueData() {
  const [venues, setVenues] = useState<Venue[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [bands, setBands] = useState<Band[]>([]);
  const [specialEvents, setSpecialEvents] = useState<SpecialEvent[]>([]);
  const [regions, setRegions] = useState<RegionsResponse>({ states: [], totalVenues: 0 });

  const load = useCallback(async () => {
    setStatus((s) => (s === "ready" ? s : "loading"));
    try {
      const [{ venues }, bandResult, regionResult, eventsResult] = await Promise.all([
        api.venues(),
        api.bands().catch(() => ({ bands: [] as Band[] })),
        api.regions().catch(() => null),
        api.events().catch(() => ({ events: [] as SpecialEvent[] })),
      ]);
      setVenues(venues);
      setBands(bandResult.bands);
      setSpecialEvents(eventsResult.events);
      setRegions(regionResult && Array.isArray(regionResult.states) ? regionResult : regionsFromVenues(venues));
      setStatus("ready");
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unexpected error");
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const patchCommunity = useCallback((id: string, community: CommunityInfo) => {
    setVenues((list) => list.map((v) => (v.id === id ? { ...v, community } : v)));
  }, []);

  const confirm = useCallback(
    async (id: string) => {
      const result = await api.confirm(id);
      patchCommunity(id, result.community);
      return result;
    },
    [patchCommunity],
  );

  const vote = useCallback(
    async (id: string, kind: TagKind, value: string) => {
      const result = await api.vote(id, kind, value);
      patchCommunity(id, result.community);
      return result;
    },
    [patchCommunity],
  );

  const report = useCallback(
    async (id: string, input: ReportInput) => {
      const result = await api.report(id, input);
      patchCommunity(id, result.community);
      return result;
    },
    [patchCommunity],
  );

  const submit = useCallback(async (input: SubmitDanceInput) => {
    // New submissions are pending review and are not added to the public list.
    const { venue } = await api.submit(input);
    return venue;
  }, []);

  return { venues, bands, specialEvents, regions, status, error, reload: load, confirm, vote, report, submit };
}
