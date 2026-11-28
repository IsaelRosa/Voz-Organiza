export interface LocalDateParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  hour: number;
  minute: number;
  weekday: number; // 0 = Sunday .. 6 = Saturday
}

const WEEKDAY_MAP: Record<string, number> = {
  domingo: 0,
  segunda: 1,
  "segunda-feira": 1,
  terca: 2,
  "terça": 2,
  "terca-feira": 2,
  "terça-feira": 2,
  quarta: 3,
  "quarta-feira": 3,
  quinta: 4,
  "quinta-feira": 4,
  sexta: 5,
  "sexta-feira": 5,
  sabado: 6,
  "sábado": 6,
};

const MONTH_MAP: Record<string, number> = {
  janeiro: 1,
  jan: 1,
  fevereiro: 2,
  fev: 2,
  marco: 3,
  "março": 3,
  mar: 3,
  abril: 4,
  abr: 4,
  maio: 5,
  mai: 5,
  junho: 6,
  jun: 6,
  julho: 7,
  jul: 7,
  agosto: 8,
  ago: 8,
  setembro: 9,
  set: 9,
  outubro: 10,
  out: 10,
  novembro: 11,
  nov: 11,
  dezembro: 12,
  dez: 12,
};

export function normalizeText(str: string): string {
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function getLocalParts(date: Date, timeZone = "America/Sao_Paulo"): LocalDateParts {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    weekday: "short",
  });
  const parts = fmt.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || "0";
  const weekdayStr = get("weekday").toLowerCase();
  const wdMap: Record<string, number> = {
    sun: 0,
    mon: 1,
    tue: 2,
    wed: 3,
    thu: 4,
    fri: 5,
    sat: 6,
  };
  let hour = Number(get("hour"));
  if (hour === 24) hour = 0;
  return {
    year: Number(get("year")),
    month: Number(get("month")),
    day: Number(get("day")),
    hour,
    minute: Number(get("minute")),
    weekday: wdMap[weekdayStr] ?? 0,
  };
}

export function zonedPartsToUtcDate(
  parts: { year: number; month: number; day: number; hour: number; minute: number },
  timeZone = "America/Sao_Paulo"
): Date {
  const utcGuess = new Date(
    Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, 0, 0)
  );
  const localInTz = getLocalParts(utcGuess, timeZone);
  const asUtc = Date.UTC(
    localInTz.year,
    localInTz.month - 1,
    localInTz.day,
    localInTz.hour,
    localInTz.minute,
    0,
    0
  );
  const targetUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    0,
    0
  );
  const diffMs = targetUtc - asUtc;
  return new Date(utcGuess.getTime() + diffMs);
}

export function addDaysToYmd(
  ymd: { year: number; month: number; day: number },
  days: number
): { year: number; month: number; day: number } {
  const d = new Date(Date.UTC(ymd.year, ymd.month - 1, ymd.day + days));
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

export interface ParsedDateTimePt {
  hasDate: boolean;
  hasTime: boolean;
  dateYmd: { year: number; month: number; day: number } | null;
  timeHm: { hour: number; minute: number } | null;
  durationMinutes: number | null;
  rangeType: "today" | "tomorrow" | "week" | "next_week" | "month" | "specific_day" | null;
  matchedExpressions: string[];
}

const NUMBER_WORDS_PT: Record<string, number> = {
  zero: 0,
  uma: 1,
  um: 1,
  duas: 2,
  dois: 2,
  tres: 3,
  "três": 3,
  quatro: 4,
  cinco: 5,
  seis: 6,
  sete: 7,
  oito: 8,
  nove: 9,
  dez: 10,
  onze: 11,
  doze: 12,
  treze: 13,
  quatorze: 14,
  catorze: 14,
  quinze: 15,
  dezesseis: 16,
  dezessete: 17,
  dezoito: 18,
  dezenove: 19,
  vinte: 20,
  "vinte e uma": 21,
  "vinte e um": 21,
  "vinte e duas": 22,
  "vinte e dois": 22,
  "vinte e tres": 23,
  "vinte e três": 23,
};

export function parsePortugueseDateTime(
  rawText: string,
  timeZone = "America/Sao_Paulo",
  referenceDate = new Date()
): ParsedDateTimePt {
  const nowParts = getLocalParts(referenceDate, timeZone);
  const norm = normalizeText(rawText);
  const matchedExpressions: string[] = [];

  let hasDate = false;
  let hasTime = false;
  let dateYmd: { year: number; month: number; day: number } | null = null;
  let timeHm: { hour: number; minute: number } | null = null;
  let durationMinutes: number | null = null;
  let rangeType: ParsedDateTimePt["rangeType"] = null;

  // 1. Duration parsing
  const durHourMatch = norm.match(
    /(?:duracao de|por|durante)\s+(\d+|uma|duas|tres)\s*horas?(?:\s+e\s+(meia|\d+\s*min(?:utos?)?))?/i
  );
  if (durHourMatch) {
    const hVal = Number(durHourMatch[1]) || NUMBER_WORDS_PT[durHourMatch[1]] || 1;
    let mins = hVal * 60;
    if (durHourMatch[2]) {
      if (durHourMatch[2].includes("meia")) mins += 30;
      else mins += Number(durHourMatch[2].replace(/\D/g, "")) || 0;
    }
    durationMinutes = mins;
    matchedExpressions.push(durHourMatch[0]);
  } else {
    const durMinMatch = norm.match(/(?:duracao de|por|durante)\s+(\d+)\s*min(?:utos?)?/i);
    if (durMinMatch) {
      durationMinutes = Number(durMinMatch[1]);
      matchedExpressions.push(durMinMatch[0]);
    }
  }

  // 2. Relative "daqui a X horas / minutos / dias"
  const relMatch = norm.match(
    /daqui\s+a\s+(\d+|uma|um|duas|dois|tres)\s+(minutos?|min|horas?|h|dias?)/i
  );
  if (relMatch) {
    const qty = Number(relMatch[1]) || NUMBER_WORDS_PT[relMatch[1]] || 1;
    const unit = relMatch[2];
    const target = new Date(referenceDate);
    if (unit.startsWith("min")) {
      target.setMinutes(target.getMinutes() + qty);
      const p = getLocalParts(target, timeZone);
      dateYmd = { year: p.year, month: p.month, day: p.day };
      timeHm = { hour: p.hour, minute: p.minute };
      hasDate = true;
      hasTime = true;
    } else if (unit.startsWith("h")) {
      target.setHours(target.getHours() + qty);
      const p = getLocalParts(target, timeZone);
      dateYmd = { year: p.year, month: p.month, day: p.day };
      timeHm = { hour: p.hour, minute: p.minute };
      hasDate = true;
      hasTime = true;
    } else if (unit.startsWith("dia")) {
      dateYmd = addDaysToYmd(nowParts, qty);
      hasDate = true;
      rangeType = "specific_day";
    }
    matchedExpressions.push(relMatch[0]);
  }

  // 3. Date keywords
  if (!hasDate) {
    if (/\bdepois de amanha\b/.test(norm)) {
      dateYmd = addDaysToYmd(nowParts, 2);
      hasDate = true;
      rangeType = "specific_day";
      matchedExpressions.push("depois de amanha");
    } else if (/\bamanha\b/.test(norm)) {
      dateYmd = addDaysToYmd(nowParts, 1);
      hasDate = true;
      rangeType = "tomorrow";
      matchedExpressions.push("amanha");
    } else if (/\bhoje\b/.test(norm)) {
      dateYmd = { year: nowParts.year, month: nowParts.month, day: nowParts.day };
      hasDate = true;
      rangeType = "today";
      matchedExpressions.push("hoje");
    } else if (/\b(proxima semana|semana que vem)\b/.test(norm)) {
      dateYmd = addDaysToYmd(nowParts, 7 - nowParts.weekday + 1);
      hasDate = true;
      rangeType = "next_week";
      matchedExpressions.push("proxima semana");
    } else if (/\b(esta semana|essa semana|desta semana|dessa semana|na semana)\b/.test(norm)) {
      dateYmd = { year: nowParts.year, month: nowParts.month, day: nowParts.day };
      hasDate = true;
      rangeType = "week";
      matchedExpressions.push("esta semana");
    } else if (/\b(este mes|esse mes|deste mes|desse mes)\b/.test(norm)) {
      dateYmd = { year: nowParts.year, month: nowParts.month, day: nowParts.day };
      hasDate = true;
      rangeType = "month";
      matchedExpressions.push("este mes");
    }
  }

  // 4. Weekday parsing ("na sexta-feira", "segunda", "proxima quarta")
  if (!hasDate) {
    const weekdayRegex =
      /\b(?:(?:na|no|para|pra|em|proxima|proximo|esta|essa|nesta|nessa)\s+)*(domingo|segunda(?:-feira)?|terca(?:-feira)?|quarta(?:-feira)?|quinta(?:-feira)?|sexta(?:-feira)?|sabado)\b/i;
    const wdMatch = norm.match(weekdayRegex);
    if (wdMatch) {
      const wdKey = wdMatch[1].toLowerCase();
      const targetWd = WEEKDAY_MAP[wdKey];
      if (targetWd !== undefined) {
        let diff = (targetWd - nowParts.weekday + 7) % 7;
        const mentionsNext = /\b(proxima|proximo|que vem)\b/.test(wdMatch[0]);
        if (diff === 0 && mentionsNext) {
          diff = 7;
        } else if (diff === 0) {
          // If user says "na sexta" and today is Friday, check if it implies today or next week; usually today unless past
          diff = 0;
        }
        dateYmd = addDaysToYmd(nowParts, diff);
        hasDate = true;
        rangeType = "specific_day";
        matchedExpressions.push(wdMatch[0]);
      }
    }
  }

  // 5. Numeric date: dd/mm(/yyyy) or "dia 15 de abril" or "dia 15"
  if (!hasDate) {
    const slashDate = norm.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
    if (slashDate) {
      const day = Number(slashDate[1]);
      const month = Number(slashDate[2]);
      let year = slashDate[3] ? Number(slashDate[3]) : nowParts.year;
      if (year < 100) year += 2000;
      if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
        dateYmd = { year, month, day };
        hasDate = true;
        rangeType = "specific_day";
        matchedExpressions.push(slashDate[0]);
      }
    }
  }

  if (!hasDate) {
    const namedMonthMatch = norm.match(
      /\b(?:dia\s+)?(\d{1,2})\s+de\s+(janeiro|jan|fevereiro|fev|marco|mar|abril|abr|maio|mai|junho|jun|julho|jul|agosto|ago|setembro|set|outubro|out|novembro|nov|dezembro|dez)(?:\s+de\s+(\d{4}))?\b/
    );
    if (namedMonthMatch) {
      const day = Number(namedMonthMatch[1]);
      const month = MONTH_MAP[namedMonthMatch[2]];
      const year = namedMonthMatch[3] ? Number(namedMonthMatch[3]) : nowParts.year;
      if (day >= 1 && day <= 31 && month) {
        dateYmd = { year, month, day };
        hasDate = true;
        rangeType = "specific_day";
        matchedExpressions.push(namedMonthMatch[0]);
      }
    }
  }

  if (!hasDate) {
    const dayOnlyMatch = norm.match(/\bdia\s+(\d{1,2})\b/);
    if (dayOnlyMatch) {
      const day = Number(dayOnlyMatch[1]);
      if (day >= 1 && day <= 31) {
        let month = nowParts.month;
        let year = nowParts.year;
        if (day < nowParts.day) {
          month += 1;
          if (month > 12) {
            month = 1;
            year += 1;
          }
        }
        dateYmd = { year, month, day };
        hasDate = true;
        rangeType = "specific_day";
        matchedExpressions.push(dayOnlyMatch[0]);
      }
    }
  }

  // 6. Time parsing
  const periodHint = /\b(da tarde|de tarde|a tarde)\b/.test(norm)
    ? "afternoon"
    : /\b(da noite|de noite|a noite)\b/.test(norm)
    ? "evening"
    : /\b(da manha|de manha|pela manha)\b/.test(norm)
    ? "morning"
    : null;

  if (!hasTime) {
    if (/\bmeio[- ]dia(?:\s+e\s+meia)?\b/.test(norm)) {
      const hasHalf = /\bmeio[- ]dia\s+e\s+meia\b/.test(norm);
      timeHm = { hour: 12, minute: hasHalf ? 30 : 0 };
      hasTime = true;
      matchedExpressions.push("meio-dia");
    } else if (/\bmeia[- ]noite\b/.test(norm)) {
      timeHm = { hour: 0, minute: 0 };
      hasTime = true;
      matchedExpressions.push("meia-noite");
    }
  }

  if (!hasTime) {
    // Pattern: "14:30", "14h30", "9h", "às 15 horas", "as 10 horas e meia", "às 9"
    const timeRegex =
      /\b(?:as|às|para\s+as|para|por\s+volta\s+das|das)?\s*(\d{1,2})\s*(?:(?::|h)\s*(\d{2})?|horas?(?:\s+e\s+(meia|\d{1,2}))?)\b/i;
    const tm = norm.match(timeRegex);
    if (tm) {
      let hour = Number(tm[1]);
      let minute = 0;
      if (tm[2]) minute = Number(tm[2]);
      else if (tm[3]) minute = tm[3] === "meia" ? 30 : Number(tm[3]);

      if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
        if (periodHint === "afternoon" && hour >= 1 && hour <= 11) {
          hour += 12;
        } else if (periodHint === "evening" && hour >= 1 && hour <= 11) {
          hour += 12;
        }
        timeHm = { hour, minute };
        hasTime = true;
        matchedExpressions.push(tm[0]);
      }
    }
  }

  if (!hasTime) {
    // Bare "às 15" or "para as 9" without word "horas"
    const bareTime = norm.match(/\b(?:as|às|para\s+as)\s+(\d{1,2})\b/);
    if (bareTime) {
      let hour = Number(bareTime[1]);
      if (hour >= 0 && hour <= 23) {
        if ((periodHint === "afternoon" || periodHint === "evening") && hour >= 1 && hour <= 11) {
          hour += 12;
        }
        timeHm = { hour, minute: 0 };
        hasTime = true;
        matchedExpressions.push(bareTime[0]);
      }
    }
  }

  if (!hasTime) {
    // Word hour like "às nove horas", "as duas da tarde"
    const wordKeys = Object.keys(NUMBER_WORDS_PT).join("|");
    const wordHourRegex = new RegExp(
      `\\b(?:as|às|para\\s+as)?\\s*(${wordKeys})\\s+(?:horas?|da\\s+tarde|da\\s+manha|da\\s+noite)\\b`,
      "i"
    );
    const wm = norm.match(wordHourRegex);
    if (wm) {
      let hour = NUMBER_WORDS_PT[wm[1].toLowerCase()];
      if (hour !== undefined && hour >= 0 && hour <= 23) {
        if ((periodHint === "afternoon" || periodHint === "evening") && hour >= 1 && hour <= 11) {
          hour += 12;
        }
        timeHm = { hour, minute: 0 };
        hasTime = true;
        matchedExpressions.push(wm[0]);
      }
    }
  }

  if (!hasTime && periodHint) {
    // Natural period phrases like "amanhã de manhã", "hoje à tarde"
    if (periodHint === "morning") {
      timeHm = { hour: 9, minute: 0 };
      hasTime = true;
      matchedExpressions.push("de manha");
    } else if (periodHint === "afternoon") {
      timeHm = { hour: 15, minute: 0 };
      hasTime = true;
      matchedExpressions.push("de tarde");
    } else if (periodHint === "evening") {
      timeHm = { hour: 19, minute: 30 };
      hasTime = true;
      matchedExpressions.push("a noite");
    }
  }

  return {
    hasDate,
    hasTime,
    dateYmd,
    timeHm,
    durationMinutes,
    rangeType,
    matchedExpressions,
  };
}

export function formatTimePt(date: Date, timeZone = "America/Sao_Paulo"): string {
  const p = getLocalParts(date, timeZone);
  if (p.minute === 0) {
    return `${p.hour}h`;
  }
  return `${p.hour}h${String(p.minute).padStart(2, "0")}`;
}

export function formatFriendlyDatePt(date: Date, timeZone = "America/Sao_Paulo"): string {
  const now = getLocalParts(new Date(), timeZone);
  const target = getLocalParts(date, timeZone);
  const tomorrow = addDaysToYmd(now, 1);

  if (target.year === now.year && target.month === now.month && target.day === now.day) {
    return "hoje";
  }
  if (
    target.year === tomorrow.year &&
    target.month === tomorrow.month &&
    target.day === tomorrow.day
  ) {
    return "amanhã";
  }

  return new Intl.DateTimeFormat("pt-BR", {
    timeZone,
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
  }).format(date);
}

export function formatFriendlyDateTimePt(date: Date, timeZone = "America/Sao_Paulo"): string {
  const d = formatFriendlyDatePt(date, timeZone);
  const t = formatTimePt(date, timeZone);
  return `${d} às ${t}`;
}
