import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CalendarDays, MapPin } from "lucide-react";

type Workout = {
  id: string;
  title: string;
  start_at: string;
  venue_id: string | null;
  is_cancelled: boolean;
};

export const scheduleTime = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  month: "long",
  day: "numeric",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function UpcomingEvents({
  db,
  clubId,
}: {
  db: SupabaseClient;
  clubId: string;
}) {
  const [events, setEvents] = useState<Workout[] | null>(null);
  const [places, setPlaces] = useState(new Map<string, string>());
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const [schedule, venues] = await Promise.all([
        db
          .rpc("list_events", {
            p_club: clubId,
            p_from: new Date().toISOString(),
          })
          .abortSignal(controller.signal),
        db
          .rpc("list_venues", { p_club: clubId })
          .abortSignal(controller.signal),
      ]);
      if (controller.signal.aborted) return;
      if (schedule.error || venues.error) {
        setFailed(true);
        return;
      }
      setPlaces(
        new Map(
          venues.data.map((venue: { id: string; name: string }) => [
            venue.id,
            venue.name,
          ]),
        ),
      );
      setEvents(schedule.data.filter((event: Workout) => !event.is_cancelled));
    }
    load();
    return () => controller.abort();
  }, [db, clubId]);

  if (failed)
    return (
      <div className="card pad stack" role="alert">
        운동 일정을 불러오지 못했어요.
        <button onClick={() => location.reload()}>다시 시도</button>
      </div>
    );
  if (!events) return <p role="status">운동 일정을 불러오는 중입니다</p>;
  const [next, ...later] = events;
  if (!next)
    return (
      <section className="card hero">
        <div className="line">
          <CalendarDays />
          다음 운동
        </div>
        <h2>예정된 운동이 없어요</h2>
      </section>
    );

  return (
    <div className="stack">
      <section className="card hero">
        <div className="line">다음 운동</div>
        <h2>{next.title}</h2>
        <div className="line">
          <CalendarDays />
          {scheduleTime.format(new Date(next.start_at))}
        </div>
        <div className="line">
          <MapPin />
          {places.get(next.venue_id ?? "") ?? "장소 미정"}
        </div>
      </section>
      {later.length > 0 && (
        <section className="stack">
          <h2>다가오는 일정</h2>
          {later.map((event) => (
            <article className="card" key={event.id}>
              <h3>{event.title}</h3>
              <p>{scheduleTime.format(new Date(event.start_at))}</p>
              {event.venue_id && <p>{places.get(event.venue_id)}</p>}
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
