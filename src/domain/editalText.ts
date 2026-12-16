export type ParsedTopic = { name: string; tag?: "NOVO" | "ATUALIZADO" };
export type ParsedNotebook = { name: string; topics: ParsedTopic[] };
export type ParsedDiscipline = { name: string; notebooks: ParsedNotebook[] };

const clean = (value: string) => value.trim().toLocaleLowerCase("pt-BR");

function extractTag(value: string): { name: string; tag?: ParsedTopic["tag"] } {
  const prefix = value.match(/^\s*(NOVO|ATUALIZADO)\s*[:–—-]?\s*(.+)$/i);
  if (prefix) return { name: prefix[2].trim(), tag: prefix[1].toLocaleUpperCase("pt-BR") as ParsedTopic["tag"] };
  const match = value.match(/(?:\s*[-–—:]?\s*\[?(NOVO|ATUALIZADO)\]?\s*)$/i);
  if (!match) return { name: value.trim() };
  return { name: value.slice(0, match.index).trim().replace(/[-–—:]$/, "").trim(), tag: match[1].toLocaleUpperCase("pt-BR") as ParsedTopic["tag"] };
}

export function parseEditalText(text: string): { disciplines: ParsedDiscipline[]; ignoredLines: number } {
  const disciplines: ParsedDiscipline[] = [];
  let ignoredLines = 0;
  let currentDiscipline: ParsedDiscipline | undefined;
  let currentNotebook: ParsedNotebook | undefined;
  let lastTopic: ParsedTopic | undefined;

  text.split(/\r?\n/).forEach(raw => {
    const line = raw.trim();
    if (!line) return;

    const discipline = line.match(/^disciplina\s*:\s*(.+)$/i);
    if (discipline) {
      const name = discipline[1].trim();
      const existing = disciplines.find(item => clean(item.name) === clean(name));
      if (existing) {
        currentDiscipline = existing;
        ignoredLines++;
      } else {
        currentDiscipline = { name, notebooks: [] };
        disciplines.push(currentDiscipline);
      }
      currentNotebook = undefined;
      lastTopic = undefined;
      return;
    }

    const notebook = line.match(/^(?:caderno|bloco)(?:\s*\d+)?\s*:\s*(.+)$/i);
    if (notebook && currentDiscipline) {
      const name = notebook[1].trim();
      const existing = currentDiscipline.notebooks.find(item => clean(item.name) === clean(name));
      if (existing) {
        currentNotebook = existing;
        ignoredLines++;
      } else {
        currentNotebook = { name, topics: [] };
        currentDiscipline.notebooks.push(currentNotebook);
      }
      lastTopic = undefined;
      return;
    }

    if (/^(NOVO|ATUALIZADO)$/i.test(line) && lastTopic) {
      lastTopic.tag = line.toLocaleUpperCase("pt-BR") as ParsedTopic["tag"];
      return;
    }

    const topic = line.match(/^[a-z]\)\s*(.+)$/i);
    if (topic && currentNotebook) {
      const extracted = extractTag(topic[1]);
      if (!extracted.name) {
        ignoredLines++;
        lastTopic = undefined;
        return;
      }
      const existing = currentNotebook.topics.find(item => clean(item.name) === clean(extracted.name));
      if (existing) {
        if (extracted.tag) existing.tag = extracted.tag;
        ignoredLines++;
        lastTopic = existing;
      } else {
        lastTopic = { name: extracted.name, ...(extracted.tag ? { tag: extracted.tag } : {}) };
        currentNotebook.topics.push(lastTopic);
      }
      return;
    }

    ignoredLines++;
  });

  const validDisciplines = disciplines.filter(item => item.notebooks.length > 0);
  ignoredLines += disciplines.length - validDisciplines.length;
  return { disciplines: validDisciplines, ignoredLines };
}
