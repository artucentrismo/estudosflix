import { useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Copy, FileText, Sparkles, Trash2, Upload } from "lucide-react";
import { disciplineRepository, notebookRepository, settingsRepository, subjectRepository, notebookSubjectRepository } from "../storage/repositories";
import { reconcileStudyCycle, type StudyCycleProgress } from "../domain/studyCycles";
import { parseEditalText } from "../domain/editalText";

type ExistingRow = { id: string; name: string; disciplineId?: string; cycleOrder?: number };
type Props = { reload: () => void };
const clean = (value: string) => value.trim().toLocaleLowerCase("pt-BR");
const aiPrompt = "Analise o edital/conteúdo programático que vou fornecer e organize-o para cadastro no EstudosFlix.\\n\\nREGRAS OBRIGATÓRIAS:\\n- Preserve a redação e a ordem do conteúdo programático.\\n- Separe por disciplina e agrupe os tópicos em blocos coerentes.\\n- Use \\"disciplina:\\" para cada matéria e \\"bloco 01:\\" para cada bloco (o sistema também aceita \\"caderno 01:\\").\\n- Dentro de cada bloco, liste os itens como a), b), c) etc., sem inventar conteúdo.\\n- Preserve etiquetas existentes NOVO e ATUALIZADO junto ao item correspondente.\\n- Não invente conteúdos, etiquetas ou estatísticas ausentes no edital.\\n- Não inclua introduções, tabelas ou comentários fora da estrutura.\\n\\nFORMATO:\\ndisciplina: Direito Constitucional\\nbloco 01: Direitos e garantias fundamentais\\na) Direitos individuais e coletivos [NOVO]\\nb) Direitos sociais [ATUALIZADO]\\nbloco 02: Organização do Estado\\na) União, estados e municípios\\n\\nAgora organize este edital:\\n[COLE AQUI O EDITAL]";

export default function ImportEdital({ reload }: Props) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const parsed = useMemo(() => parseEditalText(text), [text]);
  const notebookCount = parsed.disciplines.reduce((total, item) => total + item.notebooks.length, 0);
  const topicCount = parsed.disciplines.reduce((total, item) => total + item.notebooks.reduce((sum, notebook) => sum + notebook.topics.length, 0), 0);
  const canImport = parsed.disciplines.length > 0 && notebookCount > 0 && !busy;

  function updateText(value: string) {
    setText(value);
    setError("");
    setMessage("");
  }

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(aiPrompt);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Não foi possível copiar automaticamente. Tente selecionar e copiar o prompt.");
    }
  }

  async function importStructure() {
    if (!canImport) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const currentDisciplines = await disciplineRepository.list() as unknown as ExistingRow[];
      const currentNotebooks = await notebookRepository.list() as unknown as ExistingRow[];
      const currentSubjects = await subjectRepository.list() as unknown as ExistingRow[];
      const currentMappings = await notebookSubjectRepository.list() as unknown as { id: string; notebookId: string; subjectId: string }[];
      const createdSubjects: ExistingRow[] = [];
      const disciplineIds = new Map<string, string>();
      const createdDisciplines: ExistingRow[] = [];
      const createdNotebooks: ExistingRow[] = [];
      for (const item of parsed.disciplines) {
        const existing = currentDisciplines.find(row => clean(row.name) === clean(item.name));
        const saved = existing ?? await disciplineRepository.save({
          name: item.name,
          notebooksPerPass: 4,
          durationMinutes: 15,
          generalOrder: currentDisciplines.length + createdDisciplines.length
        });
        disciplineIds.set(clean(item.name), saved.id);
        if (!existing) createdDisciplines.push(saved as unknown as ExistingRow);
      }
      for (const item of parsed.disciplines) {
        const disciplineId = disciplineIds.get(clean(item.name))!;
        for (const notebook of item.notebooks) {
          const existing = currentNotebooks.find(row => row.disciplineId === disciplineId && clean(row.name) === clean(notebook.name))
            ?? createdNotebooks.find(row => row.disciplineId === disciplineId && clean(row.name) === clean(notebook.name));
          const savedNotebook = existing ?? await notebookRepository.save({
            name: notebook.name,
            disciplineId,
            cycleOrder: currentNotebooks.filter(row => row.disciplineId === disciplineId).length
              + createdNotebooks.filter(row => row.disciplineId === disciplineId).length
          }) as unknown as ExistingRow;
          if (!existing) createdNotebooks.push(savedNotebook);
          for (const topic of notebook.topics) {
            const existingTopic = currentSubjects.find(row => row.disciplineId === disciplineId && clean(row.name) === clean(topic.name))
              ?? createdSubjects.find(row => row.disciplineId === disciplineId && clean(row.name) === clean(topic.name));
            const savedTopic = existingTopic
              ? (topic.tag ? await subjectRepository.save({ ...existingTopic, description: topic.tag, disciplineId }) : existingTopic)
              : await subjectRepository.save({ name: topic.name, description: topic.tag, disciplineId }) as unknown as ExistingRow;
            if (!existingTopic) createdSubjects.push(savedTopic as unknown as ExistingRow);
            const mapped = currentMappings.some(mapping => mapping.notebookId === savedNotebook.id && mapping.subjectId === savedTopic.id);
            if (!mapped) await notebookSubjectRepository.save({ notebookId: savedNotebook.id, subjectId: savedTopic.id });
          }
        }
      }
      for (const disciplineId of disciplineIds.values()) {
        const ids = [...currentNotebooks, ...createdNotebooks]
          .filter(notebook => notebook.disciplineId === disciplineId)
          .sort((a, b) => (a.cycleOrder ?? 0) - (b.cycleOrder ?? 0))
          .map(notebook => notebook.id);
        const savedCycle = await settingsRepository.get("studyCycle:" + disciplineId);
        await settingsRepository.set("studyCycle:" + disciplineId, reconcileStudyCycle(
          savedCycle && typeof savedCycle === "object" ? savedCycle as StudyCycleProgress : undefined,
          disciplineId, ids
        ));
      }
      setMessage(`Importação concluída! ${createdDisciplines.length} disciplina(s), ${createdNotebooks.length} bloco(s)/caderno(s) e ${createdSubjects.length} assunto(s) novo(s) cadastrado(s). Linhas fora do padrão foram ignoradas; itens existentes foram mantidos sem duplicação.`);
      setText("");
      reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível concluir a importação. Tente novamente.");
    } finally { setBusy(false); }
  }

  return <section className="panel edital-import-panel">
    <div className="panel-heading">
      <div><span className="eyebrow">COMECE MAIS RÁPIDO</span><h2>Importar edital com ajuda da IA</h2></div>
      <span className="edital-import-icon"><FileText size={21}/></span>
    </div>
    <p className="muted-copy">Copie o prompt e cole-o na IA junto com o edital completo. Depois, cole a resposta que ela gerar no campo abaixo.</p>

    <div className="edital-text-instructions">
      <div className="edital-instruction-title"><Sparkles size={16}/> 1. Copie o prompt para a IA</div>
      <p>O prompt já orienta a IA a separar disciplinas e cadernos no padrão aceito pelo EstudosFlix.</p>
      <button type="button" className="button secondary edital-example-button" onClick={() => void copyPrompt()}>
        <Copy size={15}/> {copied ? "Prompt copiado!" : "Copiar prompt"}
      </button>
    </div>

    <label className="edital-text-label" htmlFor="edital-text-input">2. Cole aqui a resposta da IA
      <textarea id="edital-text-input" className="edital-textarea" value={text} onChange={event => updateText(event.target.value)} rows={7} spellCheck={false} placeholder={`disciplina: Direito Constitucional
bloco 01: Direitos e garantias fundamentais
a) Direitos individuais e coletivos [NOVO]
b) Direitos sociais [ATUALIZADO]
bloco 02: Organização do Estado
a) União, estados e municípios`} />
    </label>

    {text.trim() && <div className="edital-import-preview">
      <div className="edital-preview-heading"><strong>Prévia do que será importado</strong><span>{parsed.disciplines.length} disciplina(s) · {notebookCount} bloco(s)/caderno(s) · {topicCount} item(ns)</span></div>
      {parsed.disciplines.map(item => <div className="diagnostic-row" key={item.name}><span className="diagnostic-dot blue-dot"/><div><strong>{item.name}</strong><small>{item.notebooks.map((notebook, index) => `${String(index + 1).padStart(2, "0")} · ${notebook.name}${notebook.topics.length ? " (" + notebook.topics.length + " itens)" : ""}`).join("  |  ")}</small></div><b>{item.notebooks.length}</b></div>)}
      {parsed.ignoredLines > 0 && <p className="edital-ignored-note">{parsed.ignoredLines} linha(s) fora do padrão ou repetida(s) serão ignoradas.</p>}
      <div className="edital-import-actions">
        <button type="button" className="button secondary" disabled={busy} onClick={() => updateText("")}><Trash2 size={15}/> Limpar texto</button>
        <button type="button" className="button primary" disabled={!canImport} onClick={() => void importStructure()}><Upload size={16}/> {busy ? "Importando…" : "Confirmar e importar"}</button>
      </div>
    </div>}
    {error && <p className="edital-import-error" role="alert"><AlertCircle size={16}/>{error}</p>}
    {message && <p className="edital-import-success" role="status"><CheckCircle2 size={16}/>{message}</p>}
    <small className="edital-import-footnote">O importador reconhece disciplinas, blocos/cadernos, itens a), b) e etiquetas NOVO/ATUALIZADO. Os itens são cadastrados como assuntos vinculados ao bloco correspondente. Linhas fora do padrão são ignoradas.</small>
  </section>;
}
