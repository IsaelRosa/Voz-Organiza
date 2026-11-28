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

const SHOPPING_LEAD_IN = /^(?:(?:agora|por\s+favor|ent[aã]o|tamb[eé]m|(?:eu\s+)?quero|pode|poderia)[\s,]+)*/i;
const SHOPPING_ADD_START = /^(?:adicion(?:ar|e|a)|colo(?:car|ca|que)|inclu(?:ir|a|i)|bot(?:ar|e|a)|ponha|p[oõ]e|pôr|insir[ao]|inser(?:ir|e)|acrescent(?:ar|e|a)|anot(?:ar|e|a)|precis(?:o|amos)\s+comprar|compre)\b/i;
const LIST_CONNECTOR = String.raw`(?:na|no|a|à|ao|em|para|pra)(?:\s+(?:a|o))?\s+`;
const KNOWN_LIST = String.raw`(?:(?:minha\s+)?lista\s+(?:de|do|da)\s+(?:compras|supermercado|mercado|farm[áa]cia)|supermercado|mercado|farm[áa]cia)`;
const NAMED_LIST = String.raw`(?:minha\s+)?lista(?:\s+(?:de|do|da)\s+[\p{L}\p{N}\s-]+?)?`;
const DELIMITED_LIST_START = new RegExp(`^(?:${LIST_CONNECTOR})?${NAMED_LIST}\\s*[:,;]\\s*`, "iu");
const COMMON_LIST_START = new RegExp(`^(?:${LIST_CONNECTOR})?(?:${KNOWN_LIST}|(?:minha\\s+)?lista(?!\\s+(?:de|do|da)\\b))(?=\\s|[,:;.!?]|$)[\\s,:;.!?-]*`, "iu");
const LIST_END = new RegExp(`\\s+${LIST_CONNECTOR}(?:${NAMED_LIST}|${KNOWN_LIST})\\s*[.!?]*$`, "iu");
const EMPTY_ITEM = /^(?:(?:um|uma|algum|alguma|mais)\s+)?(?:item|itens|produtos?|coisas?)(?:\s+nov[oa]s?)?$|^(?:sim|ok|claro|isso|pode ser|mais)$/;

export function isShoppingAddCommand(rawText: string): boolean {
  return SHOPPING_ADD_START.test(rawText.trim().replace(SHOPPING_LEAD_IN, ""));
}

function shoppingCommandBody(rawText: string): string {
  return rawText
    .trim()
    .replace(SHOPPING_LEAD_IN, "")
    .replace(SHOPPING_ADD_START, "")
    .replace(/^comprar\b/i, "")
    .replace(/^[\s,:;!?-]+/, "")
    .replace(/^(?:tamb[eé]m|mais)\s+/i, "")
    .replace(/\s*,?\s+por\s+favor[.!?]*$/i, "")
    .trim();
}

function parseShoppingItems(body: string): ParsedShoppingItem[] {
  // A comma between digits belongs to the quantity (e.g. "1,5 litros").
  return body.split(/(?<!\d),|,(?!\d)|;+|\s+e\s+/i).flatMap((part) => {
    const parsed = parseSingleShoppingChunk(part);
    return parsed && !EMPTY_ITEM.test(parsed.normalizedName) ? [parsed] : [];
  });
}

export function extractShoppingItemsFromSentence(rawText: string): ParsedShoppingItem[] {
  return parseShoppingItems(shoppingCommandBody(rawText)
    .replace(DELIMITED_LIST_START, "")
    .replace(COMMON_LIST_START, "")
    .replace(LIST_END, ""));
}

const LIST_REFERENCE = new RegExp(
  String.raw`(?:^|\s)(?:${LIST_CONNECTOR})?(?:minha\s+)?lista\b(?:\s+(de\s+compras\s+(?:de|da|do)|de|da|do|das|dos)\b)?`,
  "iu"
);
const STORE_REFERENCE = new RegExp(
  String.raw`(?:^(?:${LIST_CONNECTOR})?|\s+${LIST_CONNECTOR})(supermercado|mercado|farm[áa]cia)\b`,
  "iu"
);
const QUANTITY_START = new RegExp(String.raw`^(?:\d+(?:[.,]\d+)?|${Object.keys(QTY_WORDS).join("|")})\s+\S`);

function listNameKey(name: string): string {
  return normalizeText(name).replace(/\s+/g, " ");
}

function isOneTypo(left: string, right: string): boolean {
  if (Math.min(left.length, right.length) < 5 || Math.abs(left.length - right.length) > 1) return false;
  const [short, long] = left.length <= right.length ? [left, right] : [right, left];
  let i = 0;
  while (i < short.length && short[i] === long[i]) i++;
  if (short.length < long.length) return short.slice(i) === long.slice(i + 1);
  if (i === short.length) return false;
  return short.slice(i + 1) === long.slice(i + 1) || (
    short[i] === long[i + 1] && short[i + 1] === long[i] && short.slice(i + 2) === long.slice(i + 2)
  );
}

function stripListSeparator(text: string): string {
  return text.replace(/^[\s,:;.!?–—-]+/, "").trim();
}

function matchListName<T extends { name: string }>(fragment: string, lists: readonly T[], listFirst: boolean) {
  const tokens = [...fragment.matchAll(/[^\s,:;.!?]+/gu)];
  const matches = lists.flatMap((list) => {
    const key = listNameKey(list.name);
    return (key === "supermercado" ? [key, "mercado", "compras"] : [key]).flatMap((alias) => {
      const lastToken = tokens[(alias.match(/[^\s,:;.!?]+/gu)?.length ?? 0) - 1];
      if (!lastToken) return [];
      const end = lastToken.index + lastToken[0].length;
      const tail = fragment.slice(end);
      const itemText = stripListSeparator(tail);
      if (!listFirst && itemText) return [];
      const spokenName = listNameKey(fragment.slice(0, end));
      const exact = spokenName === alias;
      if (!exact && (alias !== key || !isOneTypo(spokenName, key))) return [];
      return [{ list, end, itemText, exact, alias: alias !== key, separated: /^\s*[:,;–—]/u.test(tail) }];
    });
  });
  const exact = matches.filter((match) => match.exact).sort((a, b) =>
    Number(b.separated) - Number(a.separated) || b.end - a.end || Number(a.alias) - Number(b.alias)
  );
  const best = exact[0];
  if (!best) {
    // A single obvious typo (e.g. "semna") is OK; never guess between lists.
    return matches.length === 1 ? matches[0] : undefined;
  }
  if (!listFirst || best.separated) return best;

  // Old automatic lists can include the item in their name, e.g. "Dezembro dois arroz".
  // Prefer the existing "Dezembro" followed by a quantity or a known grocery item.
  return exact.find((match) => {
    if (match.end >= best.end) return false;
    const swallowed = listNameKey(fragment.slice(match.end, best.end));
    return QUANTITY_START.test(swallowed) || (!best.itemText && CATEGORY_KEYWORDS.some(
      ({ keywords }) => keywords.includes(swallowed)
    ));
  }) || best;
}

export function parseShoppingAddition<T extends { name: string }>(rawText: string, lists: readonly T[]) {
  const body = shoppingCommandBody(rawText);
  const reference = body.match(LIST_REFERENCE);
  if (reference) {
    const before = body.slice(0, reference.index).trim();
    const after = stripListSeparator(body.slice(reference.index! + reference[0].length));
    const match = matchListName(after, lists, !before);
    if (match) {
      return { list: match.list, hasNamedList: true, items: parseShoppingItems(before || match.itemText) };
    }
    if (reference[1] || (before && after)) return { list: null, hasNamedList: true, items: [] };
    return { list: null, hasNamedList: false, items: parseShoppingItems(before || after) };
  }

  const store = body.match(STORE_REFERENCE);
  if (store) {
    const before = body.slice(0, store.index).trim();
    const after = stripListSeparator(body.slice(store.index! + store[0].length));
    if (!before || !after) {
      const match = matchListName(store[1], lists, false);
      return { list: match?.list ?? null, hasNamedList: true, items: parseShoppingItems(before || after) };
    }
  }
  return { list: null, hasNamedList: false, items: parseShoppingItems(body) };
}

export function extractTargetListName(rawText: string): string | null {
  const norm = normalizeText(rawText);
  // Match known lists before the generic name so a voice prefix such as
  // "na lista do supermercado leite" doesn't create a list named "Supermercado leite".
  const known = norm.match(/\blista\s+(?:de|do|da)\s+(supermercado|mercado|farmacia|compras(?!\s+d[aeo]\s+))\b/);
  if (known) return known[1] === "farmacia" ? "Farmácia" : "Supermercado";

  const named = norm.match(/\blista\s+(?:de\s+compras\s+|de\s+|do\s+|da\s+)([a-z0-9 -]{2,30}?)(?:$|[:.,;!?]|\s+(?:e|com|para)\b)/);
  if (named) return capitalizeFirst(named[1]);
  if (/\b(?:supermercado|mercado)\b/.test(norm)) return "Supermercado";
  if (/\bfarmacia\b/.test(norm)) return "Farmácia";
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
