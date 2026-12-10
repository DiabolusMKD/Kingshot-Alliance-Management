"use client";

import { use, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Alliance, Player, AllianceEvent, EventStatus } from "@/types";
import Navigation from "@/components/Navigation";
import Breadcrumbs from "@/components/Breadcrumbs";
import EventHero from "@/components/EventHero";
import TriAllianceEventLayout from "@/components/TriAllianceEventLayout";
import EventList from "@/components/EventList";
import EventOpponents, { OpponentsState } from "@/components/EventOpponents";
import ReliabilityStats from "@/components/ReliabilityStats";
import { useToast } from "@/components/Toast";
import { useEventEditorData } from "@/components/useEventEditorData";
import { getPlayers } from "@/utils/playerService";
import { getAlliancesByKingdomId } from "@/utils/allianceService";
import { findAllianceBySlug } from "@/utils/allianceSlug";
import { findEventBySlug, getEventSlug } from "@/utils/eventSlug";
import { EventSaveInput, saveEventData } from "@/utils/eventData";
import { getLegionSchedules, utcInputToIso } from "@/utils/legionSchedule";
import {
  getAllianceEvents,
  createAllianceEvent,
  deleteAllianceEvent,
} from "@/utils/eventService";
import { useCanEdit } from "@/components/EditMode";
import styles from "./page.module.css";

const EVENT_ID = 2; // Tri Alliance event ID

interface TriAlliancePageProps {
  params: Promise<{ kingdomId: string; allianceSlug: string }>;
  searchParams: Promise<{ event?: string | string[] }>;
}

interface EventFormData {
  startsAt: string;
}

export default function TriAlliancePage({ params, searchParams }: TriAlliancePageProps) {
  const { kingdomId, allianceSlug } = use(params);
  const { event: eventParam } = use(searchParams);
  const eventSlug = Array.isArray(eventParam) ? eventParam[0] : eventParam;
  const kingdomIdNumber = Number(kingdomId);
  const basePath = `/${kingdomId}/${allianceSlug}/events/tri-alliance`;

  const router = useRouter();
  const toast = useToast();
  const canEdit = useCanEdit();

  const [alliance, setAlliance] = useState<Alliance | null | undefined>(undefined);
  const [players, setPlayers] = useState<Player[]>([]);
  const [events, setEvents] = useState<AllianceEvent[]>([]);
  // The page's bar slot for the editor's Chat text button
  const [viewButtonSlot, setViewButtonSlot] = useState<HTMLSpanElement | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [formData, setFormData] = useState<EventFormData>({ startsAt: "" });
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  // Opponents (and colors) of the open event, for the generated string
  const [opponents, setOpponents] = useState<OpponentsState | null>(null);

  // The event being edited comes from the ?event= URL param
  const selectedEvent = eventSlug ? findEventBySlug(events, eventSlug) ?? null : null;

  // Saved players (event_player) + results of the open event; the editor waits for them
  const editorData = useEventEditorData(selectedEvent, players, !isLoading);

  // Players saved in the event who left the alliance stay in it
  const editorPlayers = useMemo(
    () =>
      editorData.extraPlayers?.length
        ? [...editorData.players, ...editorData.extraPlayers]
        : editorData.players,
    [editorData.players, editorData.extraPlayers],
  );

  const loadData = async (allianceId: number) => {
    try {
      setIsLoading(true);
      const [playersData, eventsData] = await Promise.all([
        getPlayers(allianceId, kingdomIdNumber),
        getAllianceEvents(allianceId, EVENT_ID),
      ]);

      const sortedPlayers = playersData.sort((a, b) => b.power - a.power);
      setPlayers(sortedPlayers);
      setEvents(eventsData);
    } catch (error) {
      console.error("Failed to load data:", error);
      toast.error("Failed to load data");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    let isMounted = true;

    getAlliancesByKingdomId(kingdomIdNumber)
      .then((alliances) => {
        if (!isMounted) return;
        const match = findAllianceBySlug(alliances, allianceSlug) || null;
        setAlliance(match);
        if (match) {
          loadData(match.id);
        } else {
          setIsLoading(false);
        }
      })
      .catch((error) => {
        console.error('Failed to resolve alliance:', error);
        if (isMounted) {
          setAlliance(null);
          setIsLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [kingdomId, allianceSlug]);

  const openEvent = (event: AllianceEvent) => {
    router.push(`${basePath}?event=${getEventSlug(event.id!)}`);
  };

  const handleBackToList = () => {
    router.push(basePath);
  };

  const handleCreateEventClick = () => {
    setShowCreateForm(true);
    setFormData({ startsAt: "" });
  };

  const handleFormCancel = () => {
    setShowCreateForm(false);
    setFormData({ startsAt: "" });
  };

  const handleFormSubmit = async () => {
    if (!alliance) return;

    if (!formData.startsAt) {
      toast.warning("Please select a date and time");
      return;
    }

    try {
      // The time is entered in UTC (like the legion start times)
      const utcString = utcInputToIso(formData.startsAt);
      if (!utcString) throw new Error("Invalid date");

      // Create new event with UTC datetime
      const newEvent = await createAllianceEvent({
        allianceId: alliance.id,
        eventId: EVENT_ID,
        status: "not-started" as EventStatus,
        startsAt: utcString,
        assignments: undefined,
      });

      setEvents((prev) => [newEvent, ...prev]);
      setShowCreateForm(false);
      setFormData({ startsAt: "" });
      toast.success("Event created");
      openEvent(newEvent);
    } catch (error) {
      console.error("Failed to create event:", error);
      toast.error("Failed to create event");
    }
  };

  const handleSaveAssignments = async (input: EventSaveInput) => {
    if (!selectedEvent || !alliance) return;

    setIsSaving(true);
    try {
      // Event columns (status, note, start times, results) + its event_player rows
      await saveEventData(selectedEvent, input);

      toast.success("Event updated successfully");
      handleBackToList();
      await loadData(alliance.id);
    } catch (error) {
      console.error("Failed to save event:", error);
      toast.error("Failed to save event");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteEvent = async (eventId: number) => {
    if (!confirm("Are you sure you want to delete this event?")) return;

    try {
      await deleteAllianceEvent(eventId);
      setEvents((prev) => prev.filter((e) => e.id !== eventId));
      toast.success("Event deleted");
      if (selectedEvent?.id === eventId) {
        handleBackToList();
      }
    } catch (error) {
      console.error("Failed to delete event:", error);
      toast.error("Failed to delete event");
    }
  };

  if (alliance === null) {
    return (
      <>
        <Navigation />
        <main className={styles.main}>
          <div className={styles.container}>
            <Breadcrumbs />
            <p>Alliance not found.</p>
          </div>
        </main>
      </>
    );
  }

  return (
    <>
      <Navigation />
      <main className={styles.main}>
        <div className={styles.container}>
          <Breadcrumbs />
          {showCreateForm && canEdit ? (
            // Create Event Form
            <div className={styles.formModal}>
              <div className={styles.formContent}>
                <h2>Create New Tri-Alliance Event</h2>
                <p>
                  Choose a date and time for this event, in UTC (game time)
                </p>

                <div className={styles.formGroup}>
                  <label htmlFor="startsAt">Event Date & Time (UTC)</label>
                  <input
                    id="startsAt"
                    type="datetime-local"
                    value={formData.startsAt}
                    onChange={(e) =>
                      setFormData({ ...formData, startsAt: e.target.value })
                    }
                    className={styles.formInput}
                  />
                </div>

                <div className={styles.formActions}>
                  <button onClick={handleFormCancel} className={styles.cancelButton}>
                    Cancel
                  </button>
                  <button
                    onClick={handleFormSubmit}
                    className={styles.submitButton}
                  >
                    Create Event
                  </button>
                </div>
              </div>
            </div>
          ) : selectedEvent ? (
            // Event Editor View
            <>
              <EventHero eventType="tri-alliance" />
              <div className={styles.newTabBar}>
                {/* The editor's Chat text button is rendered here (live, unsaved text too) */}
                <span ref={setViewButtonSlot} className={styles.viewButtonSlot} />
                <a
                  href={`${basePath}/assignments?event=${getEventSlug(selectedEvent.id!)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={styles.backButton}
                  title="The saved teams, the opponents and a simulation of their teams"
                >
                  Battle plan ↗
                </a>
                {canEdit && <small className={styles.formHint}>Battle plan shows the saved assignments: save first.</small>}
              </div>
              {editorData.usesStartPowers && (
                <p className={styles.powerNote}>
                  This event has started: powers are each player&apos;s latest recorded power before the start.
                </p>
              )}
              {editorData.error ? (
                <p className={styles.loadError}>
                  Couldn&apos;t load this event&apos;s players: {editorData.error}
                </p>
              ) : editorData.ready ? (
                <TriAllianceEventLayout
                  key={selectedEvent.id}
                  players={editorPlayers}
                  initialAssignments={editorData.assignments!}
                  initialResults={editorData.results}
                  initialLegionSchedules={getLegionSchedules(selectedEvent)}
                  initialNotes={selectedEvent.notes ?? ""}
                  eventStatus={selectedEvent.status}
                  onSave={handleSaveAssignments}
                  onDelete={() => handleDeleteEvent(selectedEvent.id!)}
                  isSaving={isSaving}
                  opponents={opponents}
                  viewButtonSlot={viewButtonSlot}
                  renderOpponents={(readOnly, isCompleted, ownPlaces) =>
                    alliance && (
                      <EventOpponents
                        eventId={selectedEvent.id!}
                        eventType="tri-alliance"
                        ownAllianceId={alliance.id}
                        readOnly={readOnly}
                        isCompleted={isCompleted}
                        ownPlaces={ownPlaces}
                        onChange={setOpponents}
                      />
                    )
                  }
                />
              ) : (
                <p>Loading the event&apos;s players...</p>
              )}
            </>
          ) : eventSlug && !isLoading ? (
            // Unknown event id in the URL
            <p>Event not found.</p>
          ) : (
            // Events List View
            <>
              <div className={styles.header}>
                <h1 className={styles.title}>Tri-Alliance Event Management</h1>
                {canEdit && (
                  <button
                    onClick={handleCreateEventClick}
                    className={styles.createButton}
                    disabled={isLoading}
                  >
                    + Create New Event
                  </button>
                )}
              </div>

              {isLoading ? (
                <p>Loading...</p>
              ) : (
                <>
                  <EventList
                    events={events}
                    onEventClick={openEvent}
                    onDeleteEvent={handleDeleteEvent}
                    isLoading={false}
                  />
                  <ReliabilityStats events={events} />
                </>
              )}
            </>
          )}
        </div>
      </main>
    </>
  );
}
