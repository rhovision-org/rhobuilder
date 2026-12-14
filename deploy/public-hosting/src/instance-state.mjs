// Pure instance lifecycle transitions. The async manager in instances.mjs owns the
// controller calls and timers; this module owns which records are allowed to exist and
// which generation may publish a completion.
//
// Phases: absent (stopped), starting, ready, stopping. Every command that changes the
// desired state advances the generation, so a completion carrying an older generation
// can never publish into a newer attempt.

export const ACTIVE_PHASES = new Set(["starting", "ready", "stopping"]);

function nextGeneration(record) {
  return (record?.generation ?? 0) + 1;
}

function stopRecord(record, generation, at) {
  return {
    ...record,
    phase: "stopping",
    generation,
    cookie: "",
    launchUrl: "",
    updatedAt: at,
  };
}

// Reduce one command/event into a record transition. `effects` names physical work the
// executor must enqueue; an empty list means the record did not change.
// @state:SM-INST-001
// @state:SM-EVT-001
export function reduceInstance(record, event) {
  const current = record ?? null;
  const at = event.at ?? 0;
  switch (event.type) {
    case "start.requested": {
      if (current && current.phase !== "stopping") {
        return { record: current, effects: [] };
      }
      const generation = event.generation ?? nextGeneration(current);
      const next = {
        ...(current ?? { id: event.id, port: event.port }),
        id: event.id,
        port: event.port ?? current?.port,
        phase: "starting",
        generation,
        identityEpoch: event.identityEpoch ?? current?.identityEpoch ?? 0,
        leases: 0,
        cookie: "",
        launchUrl: "",
        lastActivity: at,
        updatedAt: at,
      };
      return { record: next, effects: [{ type: "start", id: next.id, generation }] };
    }
    case "stop.requested": {
      if (current?.phase === "stopping") {
        return { record: current, effects: [] };
      }
      const generation = event.generation ?? nextGeneration(current);
      const next = current
        ? stopRecord(current, generation, at)
        : {
            id: event.id,
            port: event.port ?? 0,
            phase: "stopping",
            generation,
            leases: 0,
            cookie: "",
            launchUrl: "",
            lastActivity: at,
            updatedAt: at,
          };
      return { record: next, effects: [{ type: "stop", id: event.id, generation }] };
    }
    case "start.ready": {
      if (
        !current ||
        current.phase !== "starting" ||
        current.generation !== event.generation
      ) {
        return { record: current, effects: [] };
      }
      return {
        record: {
          ...current,
          phase: "ready",
          cookie: event.cookie,
          launchUrl: event.launchUrl,
          lastActivity: at,
          updatedAt: at,
        },
        effects: [],
      };
    }
    case "start.failed":
    case "stop.completed": {
      if (!current || current.generation !== event.generation) {
        return { record: current, effects: [] };
      }
      if (event.type === "stop.completed") {
        if (current.phase !== "stopping") return { record: current, effects: [] };
        return { record: null, effects: [] };
      }
      if (current.phase !== "starting") return { record: current, effects: [] };
      const generation = nextGeneration(current);
      return {
        record: stopRecord(current, generation, at),
        effects: [{ type: "stop", id: current.id, generation }],
      };
    }
    case "lease.acquired": {
      if (!current || current.phase !== "ready") {
        return { record: current, effects: [] };
      }
      return {
        record: {
          ...current,
          leases: current.leases + 1,
          lastActivity: at,
          updatedAt: at,
        },
        effects: [],
      };
    }
    case "lease.released": {
      if (!current || current.generation !== event.generation) {
        return { record: current, effects: [] };
      }
      return {
        record: {
          ...current,
          leases: Math.max(0, current.leases - 1),
          lastActivity: at,
          updatedAt: at,
        },
        effects: [],
      };
    }
    case "reauth.committed": {
      if (
        !current ||
        current.phase !== "ready" ||
        current.generation !== event.generation
      ) {
        return { record: current, effects: [] };
      }
      return {
        record: { ...current, cookie: event.cookie, updatedAt: at },
        effects: [],
      };
    }
    case "activity": {
      if (!current || current.generation !== event.generation) {
        return { record: current, effects: [] };
      }
      return {
        record: { ...current, lastActivity: event.at ?? current.lastActivity },
        effects: [],
      };
    }
    default:
      return { record: current, effects: [] };
  }
}

export function isCurrent(record, generation, phase) {
  return Boolean(record) && record.generation === generation && (!phase || record.phase === phase);
}

export function canLease(record) {
  return Boolean(record) && record.phase === "ready";
}

export function isIdle(record, at, idleMs) {
  return (
    Boolean(record) &&
    record.phase === "ready" &&
    record.leases === 0 &&
    at - record.lastActivity >= idleMs
  );
}
