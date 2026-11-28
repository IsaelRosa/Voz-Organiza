import { normalizeText } from "@/lib/datetime-pt";

export interface ParsedShoppingItem {
  name: string;
  normalizedName: string;
  quantity: number;
  unit: string;
  category: string;
}

const QTY_WORDS: Record<string, number> = {
  um: 1,
  uma: 1,
  dois: 2,
  duas: 2,
  tres: 3,
  "três": 3,
  quatro: 4,
  cinco: 5,
  seis: 6,
  sete: 7,
  oito: 8,
  nove: 9,
  dez: 10,
  doze: 12,
  meia: 0.5,
  meio: 0.5,
};

const UNIT_CANONICAL: Record<string, string> = {
  litro: "litros",
  litros: "litros",
  l: "litros",
  ml: "ml",
  quilo: "kg",
  quilos: "kg",
  kilo: "kg",
  kilos: "kg",
  kg: "kg",
  g: "g",
  grama: "g",
  gramas: "g",
  pacote: "pacote",
  pacotes: "pacotes",
  pct: "pacote",
  caixa: "caixa",
  caixas: "caixas",
  cx: "caixa",
  garrafa: "garrafa",
  garrafas: "garrafas",
  lata: "lata",
  latas: "latas",
  pote: "pote",
  potes: "potes",
  saco: "saco",
  sacos: "sacos",
  duzia: "dúzia",
  "dúzia": "dúzia",
  duzias: "dúzias",
  "dúzias": "dúzias",
  bandeja: "bandeja",
  bandejas: "bandejas",
  rolo: "rolo",
  rolos: "rolos",
  unidade: "un",
  unidades: "un",
  un: "un",
};

const CATEGORY_KEYWORDS: Array<{ category: string; keywords: string[] }> = [
  {
    category: "Limpeza",
    keywords: [
      "detergente",
      "sabao",
      "agua sanitaria",
      "amaciante",
      "desinfetante",
      "esponja",
      "bombril",
      "alcool",
      "limpa vidro",
      "multiuso",
      "saco de lixo",
      "vassoura",
      "rodo",
      "pano",
      "alvejante",
      "cloro",
      "lustra moveis",
    ],
  },
  {
    category: "Higiene",
    keywords: [
      "papel higienico",
      "pasta de dente",
      "creme dental",
      "escova de dente",
      "sabonete",
      "shampoo",
      "xampu",
      "condicionador",
      "desodorante",
      "fio dental",
      "absorvente",
      "lenco",
      "fralda",
      "algodao",
      "cotonete",
      "barbear",
      "protetor solar",
      "hidratante",
    ],
  },
  {
    category: "Hortifruti",
    keywords: [
      "banana",
      "maca",
      "laranja",
      "limao",
      "tomate",
      "cebola",
      "alho",
      "batata",
      "cenoura",
      "alface",
      "rucula",
      "couve",
      "brocolis",
      "uva",
      "mamao",
      "melancia",
      "abacaxi",
      "manga",
      "abacate",
      "morango",
      "pepino",
      "pimentao",
      "abobrinha",
      "cheiro verde",
      "coentro",
      "salsinha",
      "fruta",
      "verdura",
      "legume",
    ],
  },
  {
    category: "Bebidas",
    keywords: [
      "agua",
      "refrigerante",
      "coca",
      "guarana",
      "suco",
      "cerveja",
      "vinho",
      "energetico",
      "cha",
      "achocolatado",
      "isotonic",
    ],
  },
  {
    category: "Alimentação",
    keywords: [
      "leite",
      "cafe",
      "acucar",
      "arroz",
      "feijao",
      "oleo",
      "azeite",
      "pao",
      "ovo",
      "ovos",
      "queijo",
      "presunto",
      "manteiga",
      "margarina",
      "requeijao",
      "iogurte",
      "macarrao",
      "molho",
      "farinha",
      "fuba",
      "sal",
      "carne",
      "frango",
      "peixe",
      "linguica",
      "salsicha",
      "biscoito",
      "bolacha",
      "cereal",
      "aveia",
      "chocolate",
      "creme de leite",
      "leite condensado",
      "maionese",
      "ketchup",
      "mostarda",
      "vinagre",
      "tempero",
      "fermento",
      "tapioca",
      "granola",
      "mel",
      "geleia",
      "sorvete",
      "pizza",
      "hamburguer",
    ],
  },
];

export function categorizeShoppingItem(itemName: string): string {
  const norm = normalizeText(itemName);
  // Check more specific multi-word matches first (e.g. "agua sanitaria" before "agua")
  for (const group of CATEGORY_KEYWORDS) {
    for (const kw of group.keywords) {
      if (norm.includes(kw)) {
        return group.category;
      }
    }
  }
  return "Outros";
}

function capitalizeFirst(text: string): string {
  const t = text.trim();
  if (!t) return t;
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function singularizeUnitIfOne(unit: string, qty: number): string {
  if (qty <= 1) {
    if (unit === "litros") return "litro";
    if (unit === "pacotes") return "pacote";
    if (unit === "caixas") return "caixa";
    if (unit === "garrafas") return "garrafa";
    if (unit === "latas") return "lata";
    if (unit === "potes") return "pote";
    if (unit === "sacos") return "saco";
    if (unit === "bandejas") return "bandeja";
    if (unit === "rolos") return "rolo";
    if (unit === "dúzias") return "dúzia";
  } else {
    if (unit === "litro") return "litros";
    if (unit === "pacote") return "pacotes";
    if (unit === "caixa") return "caixas";
    if (unit === "garrafa") return "garrafas";
    if (unit === "lata") return "latas";
    if (unit === "pote") return "potes";
    if (unit === "saco") return "sacos";
    if (unit === "bandeja") return "bandejas";
    if (unit === "rolo") return "rolos";
    if (unit === "dúzia") return "dúzias";
  }
  return unit;
}

export function parseSingleShoppingChunk(rawChunk: string): ParsedShoppingItem | null {
  let clean = rawChunk
    .trim()
    .replace(/^[.,;:!?-]+|[.,;:!?-]+$/g, "")
    .replace(/^(?:o|a|os|as|uns|umas|mais)\s+/i, "")
    .trim();

  if (!clean || clean.length < 2) return null;

  let quantity = 1;
  let unit = "un";

  const unitKeys = Object.keys(UNIT_CANONICAL).join("|");
  const qtyWordKeys = Object.keys(QTY_WORDS).join("|");

  // Pattern 1: "<qty> <unit> de <item>" (e.g., "dois litros de leite", "1 pacote de café", "500 g de queijo")
  const qtyUnitRegex = new RegExp(
    `^(\\d+(?:[.,]\\d+)?|${qtyWordKeys})\\s*(${unitKeys})\\s+(?:de\\s+)?(.+)$`,
    "i"
  );
  const m1 = clean.match(qtyUnitRegex);

  if (m1) {
    const rawQty = m1[1].toLowerCase().replace(",", ".");
    quantity = Number(rawQty) || QTY_WORDS[normalizeText(rawQty)] || 1;
    const rawUnit = normalizeText(m1[2]);
    unit = singularizeUnitIfOne(UNIT_CANONICAL[rawUnit] || rawUnit, quantity);
    clean = m1[3].trim();
  } else {
    // Pattern 2: "<qty><unit> de <item>" (e.g., "500g de queijo", "2L de leite")
    const compactRegex = new RegExp(
      `^(\\d+(?:[.,]\\d+)?)(kg|g|ml|l)\\s+(?:de\\s+)?(.+)$`,
      "i"
    );
    const m2 = clean.match(compactRegex);
    if (m2) {
      quantity = Number(m2[1].replace(",", ".")) || 1;
      const rawUnit = normalizeText(m2[2]);
      unit = singularizeUnitIfOne(UNIT_CANONICAL[rawUnit] || rawUnit, quantity);
      clean = m2[3].trim();
    } else {
      // Pattern 3: "<qty> <item>" (e.g., "2 detergentes", "3 maçãs", "dois pães")
      const bareQtyRegex = new RegExp(
        `^(\\d+(?:[.,]\\d+)?|${qtyWordKeys})\\s+(.+)$`,
        "i"
      );
      const m3 = clean.match(bareQtyRegex);
      if (m3) {
        const rawQty = m3[1].toLowerCase().replace(",", ".");
        const parsedQty = Number(rawQty) || QTY_WORDS[normalizeText(rawQty)];
        if (parsedQty && m3[2].trim().length >= 2) {
          quantity = parsedQty;
          clean = m3[2].trim();
        }
      }
    }
  }

  clean = clean.replace(/^(?:o|a|os|as)\s+/i, "").trim();
  if (!clean || clean.length < 2) return null;

  const displayName = capitalizeFirst(clean);
  const normalizedName = normalizeText(clean);
  const category = categorizeShoppingItem(clean);

  return {
    name: displayName,
    normalizedName,
    quantity,
    unit,
    category,
  };
}

export function extractShoppingItemsFromSentence(rawText: string): ParsedShoppingItem[] {
  // Remove leading command verbs and trailing list references
  let body = rawText
    .replace(/^(?:agora\s+|por favor\s+|entao\s+|então\s+|tambem\s+|também\s+)*/i, "")
    .replace(
      /^(?:adicione|adiciona|coloque|coloca|inclua|inclui|bote|bota|ponha|poe|põe|insira|insere|acrescente|acrescenta|preciso comprar|precisamos comprar|compre|comprar|anote|anota)\s+/i,
      ""
    )
    .replace(/^(?:tambem|também|mais)\s+/i, "")
    .replace(
      /^(?:na|a|à|para\s+a|pra|em)\s+(?:minha\s+)?lista(?:\s+(?:de|do|da)\s+[\p{L}\s]+?)?\s*[:,-]\s*/iu,
      ""
    )
    .replace(
      /\s+(?:na|a|à|para\s+a|pra|em)\s+(?:minha\s+)?lista(?:\s+(?:de|do|da)\s+[\p{L}\s]+)?\.?$/iu,
      ""
    )
    .replace(/\s+(?:na|a|à)\s+lista\.?$/i, "")
    .trim();

  // If sentence still contains a colon ("lista de supermercado: leite, pão, ovos e queijo"), grab after colon
  const colonIdx = body.indexOf(":");
  if (colonIdx !== -1 && colonIdx < body.length - 2) {
    body = body.slice(colonIdx + 1).trim();
  }

  // Split by commas, semicolons, and " e " (while preserving phrases like "sabão em pó" — note "em" != "e")
  const rawParts = body
    .split(/[,;]+|\s+e\s+/i)
    .map((p) => p.trim())
    .filter(Boolean);

  const items: ParsedShoppingItem[] = [];
  for (const part of rawParts) {
    const parsed = parseSingleShoppingChunk(part);
    if (parsed) {
      items.push(parsed);
    }
  }

  return items;
}

export function extractTargetListName(rawText: string): string | null {
  const norm = normalizeText(rawText);
  const m = norm.match(
    /lista\s+(?:de\s+compras\s+|de\s+|do\s+|da\s+)([a-z0-9\s]{2,30}?)(?:$|[:.,!?]|\s+(?:e|com|para)\b)/
  );
  if (m && m[1]) {
    const candidate = m[1].trim();
    if (
      candidate === "compras" ||
      candidate === "supermercado" ||
      candidate === "mercado"
    ) {
      return "Supermercado";
    }
    return capitalizeFirst(candidate);
  }
  if (norm.includes("supermercado") || norm.includes("mercado")) {
    return "Supermercado";
  }
  if (norm.includes("farmacia")) {
    return "Farmácia";
  }
  return null;
}

export function formatShoppingItemLine(item: {
  name: string;
  quantity: number;
  unit: string;
}): string {
  const qtyStr = Number.isInteger(item.quantity)
    ? String(item.quantity)
    : String(item.quantity).replace(".", ",");
  if (item.unit === "un") {
    return item.quantity === 1 ? item.name : `${qtyStr} ${item.name}`;
  }
  return `${qtyStr} ${item.unit} de ${item.name.toLowerCase()}`;
}
