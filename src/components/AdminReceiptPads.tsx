import { FormEvent, useMemo, useState } from 'react';
import { AlertCircle, BookOpen, Check, ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react';
import { Agent, Collection, etb, formatDate, isoToday } from '@/types';
import { useLang } from '@/i18n';
import { DEFAULT_PAD_SIZE, MAX_RECEIPTS_PER_ENTRY, NewReceiptPadInput, ReceiptPad, compactNumbers, overlappingPad, parsePads, splitIntoPads, summarizeAgent } from '@/receiptPads';

type Props = {
  agents: Agent[];
  collections: Collection[];
  pads: ReceiptPad[];
  /** Saves all pads of one entry together: either every pad is saved or none. */
  onAdd: (inputs: NewReceiptPadInput[]) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
};

/** Administrator only: gives receipt pads to agents and shows given / used / remaining for each agent. */
export function AdminReceiptPads({ agents, collections, pads, onAdd, onDelete }: Props) {
  const { lang } = useLang();
  const tr = (en: string, am: string) => (lang === 'am' ? am : en);

  const [agentId, setAgentId] = useState('');
  const [range, setRange] = useState('');
  const [issuedDate, setIssuedDate] = useState(isoToday);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState('');

  const rows = useMemo(
    () => agents.map((agent) => ({ agent, summary: summarizeAgent(agent.id, pads, collections) })),
    [agents, pads, collections],
  );

  const totals = rows.reduce(
    (sum, row) => ({ pads: sum.pads + row.summary.pads.length, padsLeft: sum.padsLeft + row.summary.padsLeft, given: sum.given + row.summary.given, used: sum.used + row.summary.used, remaining: sum.remaining + row.summary.remaining }),
    { pads: 0, padsLeft: 0, given: 0, used: 0, remaining: 0 },
  );

  const parsed = parsePads(range);
  const parsedReceipts = parsed ? parsed.reduce((sum, item) => sum + item.count, 0) : 0;
  // A long range is cut into pads of 50 (978601-979100 -> 10 pads).
  const expanded = parsed ? parsed.flatMap(splitIntoPads) : [];

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setSuccess('');

    if (!agentId) return setError(tr('Choose the agent.', 'ወኪሉን ይምረጡ።'));
    if (!parsed) return setError(tr('Write the receipt numbers as first-last, for example 978601-978650.', 'የደረሰኝ ቁጥሮቹን የመጀመሪያ-የመጨረሻ ብለው ይጻፉ፣ ለምሳሌ 978601-978650።'));
    if (parsedReceipts > MAX_RECEIPTS_PER_ENTRY) return setError(tr(`One entry can hold at most ${MAX_RECEIPTS_PER_ENTRY} receipts (${MAX_RECEIPTS_PER_ENTRY / DEFAULT_PAD_SIZE} pads).`, `በአንድ ጊዜ ከ${MAX_RECEIPTS_PER_ENTRY} ደረሰኞች (${MAX_RECEIPTS_PER_ENTRY / DEFAULT_PAD_SIZE} ፓዶች) በላይ ማስገባት አይቻልም።`));
    for (let i = 0; i < parsed.length; i++) {
      for (let j = i + 1; j < parsed.length; j++) {
        if (parsed[i].first <= parsed[j].last && parsed[j].first <= parsed[i].last) {
          return setError(tr('Two of the ranges you wrote overlap each other.', 'ከጻፉት ክልሎች ሁለቱ እርስ በርስ ይደራረባሉ።'));
        }
      }
    }
    const partial = parsed.find((item) => item.count % DEFAULT_PAD_SIZE !== 0);
    if (partial) {
      const full = Math.floor(partial.count / DEFAULT_PAD_SIZE);
      const rest = partial.count % DEFAULT_PAD_SIZE;
      const ok = window.confirm(
        full === 0
          ? tr(
              `A normal pad has ${DEFAULT_PAD_SIZE} receipts, but ${partial.first}-${partial.last} has ${partial.count}. Save it anyway?`,
              `አንድ ፓድ ${DEFAULT_PAD_SIZE} ደረሰኞች አሉት፤ ${partial.first}-${partial.last} ግን ${partial.count} ነው። ቢሆንም ይቀመጥ?`,
            )
          : tr(
              `${partial.first}-${partial.last} has ${partial.count} receipts: ${full} full pads of ${DEFAULT_PAD_SIZE} and one pad of ${rest}. Save it anyway?`,
              `${partial.first}-${partial.last} ${partial.count} ደረሰኞች አሉት፦ ${full} ሙሉ ፓዶች (እያንዳንዳቸው ${DEFAULT_PAD_SIZE}) እና አንድ ፓድ ${rest} ደረሰኝ ያለው። ቢሆንም ይቀመጥ?`,
            ),
      );
      if (!ok) return;
    }
    for (const item of parsed) {
      const clash = overlappingPad(pads, item.first, item.last);
      if (clash) {
        const owner = agents.find((a) => a.id === clash.agentId)?.name ?? '';
        const clashRange = `${clash.startNumber}-${(clash.startNumber ?? 0) + clash.count - 1}`;
        return setError(
          tr(
            `${item.first}-${item.last} overlaps a pad already given to ${owner} (${clashRange}).`,
            `${item.first}-${item.last} ቀደም ሲል ለ${owner} ከተሰጠ ፓድ (${clashRange}) ጋር ይደራረባል።`,
          ),
        );
      }
    }
    if (!issuedDate || issuedDate > isoToday) return setError(tr('Choose today or an earlier date.', 'የዛሬን ወይም ቀደም ያለ ቀን ይምረጡ።'));

    setBusy(true);
    setError('');
    try {
      // All pads are saved in ONE request: either every pad is saved or none.
      await onAdd(expanded.map((item) => ({ agentId, count: item.count, startNumber: item.first, issuedDate, notes: notes.trim() })));
      const name = agents.find((a) => a.id === agentId)?.name ?? '';
      setSuccess(`${name} · ${expanded.length} ${tr(expanded.length === 1 ? 'pad' : 'pads', 'ፓድ')} · ${parsedReceipts} ${tr('receipts', 'ደረሰኞች')}`);
      setAgentId('');
      setRange('');
      setNotes('');
      window.setTimeout(() => setSuccess(''), 5000);
    } catch (err) {
      console.error('Receipt pad error:', err);
      setError((err as { message?: string })?.message || tr('Could not save. Please try again.', 'ማስቀመጥ አልተቻለም። እንደገና ይሞክሩ።'));
    }
    setBusy(false);
  };

  const remove = async (pad: ReceiptPad) => {
    const ok = window.confirm(tr('Delete this pad record? (Use this only if it was entered by mistake.)', 'ይህን የፓድ መዝገብ ይሰረዝ? (በስህተት ከገባ ብቻ ይጠቀሙ።)'));
    if (!ok) return;
    setDeleteError('');
    try {
      await onDelete(pad.id);
    } catch (err) {
      setDeleteError((err as { message?: string })?.message || tr('Could not delete.', 'መሰረዝ አልተቻለም።'));
    }
  };

  const rangeText = (pad: ReceiptPad) => (pad.startNumber === null ? tr('number not written', 'ቁጥር አልተጻፈም') : `${pad.startNumber} – ${pad.startNumber + pad.count - 1}`);

  return (
    <div className="space-y-6">
      <div className="animate-slide-up">
        <div className="text-xs font-bold uppercase tracking-[.18em] text-[#2cb67d]">{tr('Office control', 'የቢሮ ቁጥጥር')}</div>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-[#102a43]">{tr('Receipt pads', 'የደረሰኝ ፓዶች')}</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[#627d98]">
          {tr(
            'Record the receipt pads you give to each agent. The page shows how many receipts each agent received, used and still has. Only the administrator can see this page.',
            'ለእያንዳንዱ ወኪል የሰጡትን የደረሰኝ ፓድ ይመዝግቡ። ገጹ እያንዳንዱ ወኪል ስንት ደረሰኝ እንደተቀበለ፣ ስንት እንደተጠቀመ እና ስንት እንደቀረው ያሳያል። ይህን ገጽ አድሚኑ ብቻ ያየዋል።',
          )}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {[
          { label: tr('Pads', 'ፓዶች'), value: totals.pads, tone: 'text-[#102a43]' },
          { label: tr('Pads left', 'የቀሩ ፓዶች'), value: totals.padsLeft, tone: 'text-[#157a56]' },
          { label: tr('Receipts given', 'የተሰጡ ደረሰኞች'), value: totals.given, tone: 'text-[#102a43]' },
          { label: tr('Used', 'የተጠቀሙት'), value: totals.used, tone: 'text-[#2d7dd2]' },
          { label: tr('Remaining', 'የቀረው'), value: totals.remaining, tone: 'text-[#157a56]' },
        ].map((card) => (
          <div key={card.label} className="rounded-2xl border border-[#d9e2ec] bg-white p-5 shadow-sm">
            <div className="text-xs font-semibold text-[#829ab1]">{card.label}</div>
            <div className={`mt-2 font-display text-2xl font-bold ${card.tone}`}>{card.value}</div>
          </div>
        ))}
      </div>

      {success && (
        <div className="animate-scale-in flex items-center gap-3 rounded-2xl border border-[#2cb67d]/30 bg-[#e5f6ef] px-5 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#2cb67d] text-white"><Check size={20} /></div>
          <div>
            <div className="text-sm font-bold text-[#157a56]">{tr('Pad recorded', 'ፓዱ ተመዝግቧል')}</div>
            <div className="text-xs text-[#157a56]/80">{success}</div>
          </div>
        </div>
      )}

      <form onSubmit={submit} className="rounded-2xl border border-[#d9e2ec] bg-white p-5 shadow-sm sm:p-7">
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#e5f6ef] text-[#157a56]"><BookOpen size={19} /></div>
          <div>
            <h3 className="font-display font-bold text-[#102a43]">{tr('Give a pad to an agent', 'ለወኪል ፓድ ይስጡ')}</h3>
            <p className="text-xs text-[#829ab1]">{tr('When the agent saves a collection, the system checks his receipt number against this range and shows how many receipts are used and how many are left.', 'ወኪሉ ገቢ ሲያስገባ ስርዓቱ የደረሰኝ ቁጥሩን ከዚህ ክልል ጋር ያመሳስላል፤ ስንት እንደተጠቀመ እና ስንት እንደቀረ ያሳያል።')}</p>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold text-[#334e68]">{tr('Agent', 'ወኪል')} <span className="text-[#c0392b]">*</span></span>
            <select value={agentId} onChange={(e) => setAgentId(e.target.value)} className="input">
              <option value="">{tr('Choose agent', 'ወኪል ይምረጡ')}</option>
              {agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold text-[#334e68]">{tr('Date given', 'የተሰጠበት ቀን')} <span className="text-[#c0392b]">*</span></span>
            <input type="date" value={issuedDate} max={isoToday} onChange={(e) => setIssuedDate(e.target.value)} className="input" />
          </label>
          <label className="block sm:col-span-2">
            <span className="mb-1.5 block text-sm font-semibold text-[#334e68]">{tr('Receipt numbers of the pad(s)', 'የፓድ(ዎቹ) የደረሰኝ ቁጥሮች')} <span className="text-[#c0392b]">*</span></span>
            <input value={range} onChange={(e) => setRange(e.target.value)} placeholder="978601-979100" className="input" />
            <span className="mt-1.5 block text-xs text-[#829ab1]">
              {range.trim() === ''
                ? tr('Several pads at once: write the first number of the first pad and the last number of the last pad, e.g. 978601-979100 becomes 10 pads of 50.', 'ብዙ ፓዶችን በአንድ ጊዜ፦ የመጀመሪያውን ፓድ የመጀመሪያ ቁጥር እና የመጨረሻውን ፓድ የመጨረሻ ቁጥር ይጻፉ፤ ለምሳሌ 978601-979100 ወደ 10 ፓዶች (እያንዳንዳቸው 50) ይከፈላል።')
                : parsed
                  ? `${parsed.map((item) => `${item.first}-${item.last}`).join(' + ')} = ${expanded.length} ${tr(expanded.length === 1 ? 'pad' : 'pads', 'ፓድ')} · ${parsedReceipts} ${tr('receipts', 'ደረሰኞች')}`
                  : <span className="text-[#c0392b]">{tr('Not valid. Write first-last, for example 978601-978650.', 'ትክክል አይደለም። የመጀመሪያ-የመጨረሻ ብለው ይጻፉ፣ ለምሳሌ 978601-978650።')}</span>}
            </span>
          </label>
        </div>

        <label className="mt-4 block">
          <span className="mb-1.5 block text-sm font-semibold text-[#334e68]">{tr('Note', 'ማስታወሻ')} <span className="font-normal text-[#829ab1]">({tr('optional', 'አማራጭ')})</span></span>
          <input value={notes} onChange={(e) => setNotes(e.target.value)} className="input" />
        </label>

        {error && (
          <p className="mt-4 flex items-start gap-2 rounded-xl bg-[#fff1f0] px-4 py-3 text-sm text-[#c0392b]"><AlertCircle size={16} className="mt-0.5 shrink-0" /> {error}</p>
        )}

        <button type="submit" disabled={busy} className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#2cb67d] py-4 text-sm font-bold text-white shadow-lg shadow-[#2cb67d]/20 transition hover:bg-[#239b68] disabled:opacity-70">
          <Plus size={18} /> {busy ? tr('Saving…', 'በማስቀመጥ ላይ…') : tr('Record pad', 'ፓዱን መዝግብ')}
        </button>
      </form>

      {deleteError && <p className="rounded-xl bg-[#fff1f0] px-4 py-3 text-sm text-[#c0392b]">{deleteError}</p>}

      <div className="space-y-3">
        {rows.length === 0 && <div className="rounded-2xl border border-[#d9e2ec] bg-white py-12 text-center text-sm text-[#829ab1]">{tr('No agents yet.', 'እስካሁን ወኪል የለም።')}</div>}
        {rows.map(({ agent, summary }) => {
          const open = openId === agent.id;
          const percent = summary.given > 0 ? Math.round((summary.used / summary.given) * 100) : 0;
          const low = summary.given > 0 && summary.remaining <= 5;
          // Pads in the order of their receipt numbers: Pad 1, Pad 2, ...
          const ordered = [...summary.pads].sort((a, b) => (a.pad.startNumber ?? 0) - (b.pad.startNumber ?? 0) || a.pad.issuedDate.localeCompare(b.pad.issuedDate));
          return (
            <section key={agent.id} className="rounded-2xl border border-[#d9e2ec] bg-white shadow-sm">
              <button type="button" onClick={() => setOpenId(open ? null : agent.id)} className="flex w-full items-center gap-4 p-5 text-left">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#eaf2fb] text-sm font-bold text-[#2d7dd2]">{agent.avatar}</div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-display font-bold text-[#102a43]">{agent.name}</span>
                    {summary.skipped > 0 && (
                      <span className="rounded-full bg-[#fff5dc] px-2 py-0.5 text-[11px] font-bold text-[#a36b05]">⚠ {summary.skipped} {tr('skipped', 'የተዘለሉ')}</span>
                    )}
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#f0f4f8]">
                    <div className={`h-full rounded-full ${low ? 'bg-[#e4b44c]' : 'bg-[#2cb67d]'}`} style={{ width: `${percent}%` }} />
                  </div>
                </div>
                <div className="grid shrink-0 grid-cols-5 gap-3 text-center text-xs sm:gap-4">
                  <div><div className="font-semibold text-[#829ab1]">{tr('Pads', 'ፓዶች')}</div><div className="font-display text-lg font-bold text-[#102a43]">{summary.pads.length}</div></div>
                  <div><div className="font-semibold text-[#829ab1]">{tr('Pads left', 'የቀሩ ፓዶች')}</div><div className="font-display text-lg font-bold text-[#157a56]">{summary.padsLeft}</div></div>
                  <div><div className="font-semibold text-[#829ab1]">{tr('Receipts', 'ደረሰኞች')}</div><div className="font-display text-lg font-bold text-[#102a43]">{summary.given}</div></div>
                  <div><div className="font-semibold text-[#829ab1]">{tr('Used', 'የተጠቀሙት')}</div><div className="font-display text-lg font-bold text-[#2d7dd2]">{summary.used}</div></div>
                  <div><div className="font-semibold text-[#829ab1]">{tr('Left', 'የቀረው')}</div><div className={`font-display text-lg font-bold ${low ? 'text-[#a36b05]' : 'text-[#157a56]'}`}>{summary.remaining}</div></div>
                </div>
                {open ? <ChevronUp size={18} className="shrink-0 text-[#829ab1]" /> : <ChevronDown size={18} className="shrink-0 text-[#829ab1]" />}
              </button>

              {open && (
                <div className="space-y-3 border-t border-[#e9eff5] p-5">
                  {summary.pads.length === 0 && <p className="text-sm text-[#829ab1]">{tr('No pad has been given to this agent yet.', 'ለዚህ ወኪል እስካሁን ፓድ አልተሰጠም።')}</p>}
                  {summary.outside.length > 0 && (
                    <div className="rounded-xl border border-[#e4b44c]/50 bg-[#fff9e8] p-4 text-xs text-[#8b650b]">
                      <div className="font-bold">{tr('Receipt numbers that are not in any pad given to this agent', 'ለዚህ ወኪል ከተሰጠ ከማንኛውም ፓድ ውጭ የሆኑ የደረሰኝ ቁጥሮች')} ({summary.outside.length})</div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {summary.outside.map((u, i) => (
                          <span key={`${u.receipt}-${i}`} className="rounded-lg bg-white/70 px-2.5 py-1 font-bold">{u.receipt} <span className="font-normal">{u.count > 1 ? `· ${u.count} ${tr('numbers outside', 'ከክልል ውጭ ቁጥሮች')} ` : ''}· {formatDate(u.date)} · {etb(u.amount)}</span></span>
                        ))}
                      </div>
                    </div>
                  )}
                  {ordered.map((status, index) => (
                    <div key={status.pad.id} className="rounded-xl border border-[#e9eff5] bg-[#f8fafc] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-sm font-bold text-[#102a43]">{tr('Pad', 'ፓድ')} {index + 1} · {rangeText(status.pad)} <span className="font-normal text-[#829ab1]">· {formatDate(status.pad.issuedDate)}</span>
                          <span className={`ml-2 rounded-full px-2 py-0.5 text-[10px] font-bold ${status.remaining === 0 ? 'bg-[#eef2f6] text-[#52677d]' : status.used === 0 ? 'bg-[#e5f6ef] text-[#157a56]' : 'bg-[#eaf2fb] text-[#2d7dd2]'}`}>
                            {status.remaining === 0 ? tr('Finished', 'አልቋል') : status.used === 0 ? tr('Not started', 'አልተጀመረም') : tr('In use', 'በመጠቀም ላይ')}
                          </span>
                        </div>
                        <button type="button" onClick={() => void remove(status.pad)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-[#c0392b] hover:bg-[#fff1f0]"><Trash2 size={13} /> {tr('Delete', 'ሰርዝ')}</button>
                      </div>
                      <div className="mt-2 text-xs text-[#627d98]">
                        {tr('Receipts', 'ደረሰኞች')} {status.given} · {tr('Used', 'የተጠቀሙት')} {status.used} · {tr('Left', 'የቀረው')} <span className="font-bold text-[#157a56]">{status.remaining}</span>
                        {!status.byNumber && <span className="ml-2 text-[#a36b05]">({tr('estimated: first number not written', 'ግምት፡ የመጀመሪያው ቁጥር አልተጻፈም')})</span>}
                      </div>
                      {status.pad.notes && <div className="mt-1 text-xs italic text-[#829ab1]">“{status.pad.notes}”</div>}
                      <div className="mt-3">
                        <div className="text-xs font-semibold text-[#334e68]">{tr('Receipt numbers the agent entered', 'ወኪሉ ያስገባቸው የደረሰኝ ቁጥሮች')} ({status.usedReceipts.length})</div>
                        {status.usedReceipts.length === 0 ? (
                          <p className="mt-1 text-xs text-[#829ab1]">{tr('None yet.', 'እስካሁን የለም።')}</p>
                        ) : (
                          <div className="mt-2 flex flex-wrap gap-2">
                            {status.usedReceipts.map((u, i) => (
                              <span
                                key={`${u.receipt}-${i}`}
                                title={`${formatDate(u.date)} · ${etb(u.amount)}`}
                                className={`rounded-lg px-2.5 py-1 text-xs font-bold ${u.duplicate ? 'bg-[#fff1f0] text-[#c0392b]' : 'bg-[#eaf2fb] text-[#2d7dd2]'}`}
                              >
                                {u.receipt} <span className="font-normal opacity-70">{u.count > 1 ? `· ${u.count} ${tr('receipts', 'ደረሰኞች')} ` : ''}· {formatDate(u.date)} · {etb(u.amount)}</span>
                              </span>
                            ))}
                          </div>
                        )}
                        {status.usedReceipts.some((u) => u.duplicate) && (
                          <p className="mt-2 text-xs font-semibold text-[#c0392b]">{tr('Red = the same receipt number was entered more than once.', 'ቀይ = ተመሳሳይ የደረሰኝ ቁጥር ከአንድ ጊዜ በላይ ገብቷል።')}</p>
                        )}
                      </div>
                      {status.skippedNumbers.length > 0 && (
                        <div className="mt-3 rounded-lg border border-[#e4b44c]/50 bg-[#fff9e8] p-3 text-xs text-[#8b650b]">
                          <span className="font-bold">⚠ {tr('Skipped receipts', 'የተዘለሉ ደረሰኞች')} ({status.skippedNumbers.length}):</span>{' '}
                          <span className="break-words font-bold">{compactNumbers(status.skippedNumbers)}</span>
                          <div className="mt-1">{tr('Not used, but receipts after them were used. Ask the agent where they are.', 'አልተጠቀሙም፣ ነገር ግን ከእነሱ በኋላ ያሉ ደረሰኞች ተጠቅመዋል። ወኪሉን የት እንዳሉ ይጠይቁ።')}</div>
                        </div>
                      )}
                      {status.byNumber && status.pendingNumbers.length > 0 && (
                        <div className="mt-3 text-xs text-[#627d98]">
                          <span className="font-semibold">{tr('Remaining receipts (not used yet)', 'የቀሩ ደረሰኞች (ገና ያልተጠቀሙ)')} ({status.pendingNumbers.length}):</span>{' '}
                          <span className="break-words">{compactNumbers(status.pendingNumbers)}</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
