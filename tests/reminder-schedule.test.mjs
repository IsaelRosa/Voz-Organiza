import assert from "node:assert/strict";
import { test } from "node:test";
import { planAssistantAppointmentOffsets, planReminderTimes } from "../src/lib/reminder-schedule.ts";

const startAt = new Date("2026-11-28T23:50:00Z");
const now = new Date("2026-11-28T23:44:20Z");
const defaults = [1440, 60, 15];

test("reunião em seis minutos ganha aviso na hora se todos os avisos padrão já passaram", () => {
  assert.deepEqual(planReminderTimes(startAt, defaults, now), []);
  const plan = planAssistantAppointmentOffsets(startAt, defaults, now);
  assert.equal(plan.fallbackAtStart, true);
  assert.deepEqual(plan.offsetsMinutes, [1440, 60, 15, 0]);
  assert.deepEqual(planReminderTimes(startAt, plan.offsetsMinutes, now), [
    { offsetMinutes: 0, scheduledFor: startAt },
  ]);
  assert.deepEqual(defaults, [1440, 60, 15]);
});

test("preserva antecedência ainda disponível e a tolerância de um minuto", () => {
  const earlier = new Date("2026-11-28T23:35:30Z");
  const plan = planAssistantAppointmentOffsets(startAt, defaults, earlier);
  assert.equal(plan.fallbackAtStart, false);
  assert.deepEqual(plan.offsetsMinutes, defaults);
  assert.deepEqual(planReminderTimes(startAt, plan.offsetsMinutes, earlier), [
    { offsetMinutes: 15, scheduledFor: new Date("2026-11-28T23:35:00Z") },
  ]);
});

test("não repete um aviso na hora já configurado", () => {
  const plan = planAssistantAppointmentOffsets(startAt, [15, 0], now);
  assert.equal(plan.fallbackAtStart, false);
  assert.deepEqual(plan.offsetsMinutes, [15, 0]);
  assert.deepEqual(planReminderTimes(startAt, [15, 0, 0], now), [
    { offsetMinutes: 0, scheduledFor: startAt },
  ]);
});

test("não inventa lembretes para evento passado ou sem horários selecionados", () => {
  const past = new Date("2026-11-28T23:00:00Z");
  assert.deepEqual(planAssistantAppointmentOffsets(past, defaults, now), { offsetsMinutes: defaults, fallbackAtStart: false });
  assert.deepEqual(planAssistantAppointmentOffsets(startAt, [], now), { offsetsMinutes: [], fallbackAtStart: false });
});
