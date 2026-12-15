"use client";

import { useState } from "react";

type Step = { title: string; who: string; text: string[] };

const STEPS: Step[] = [
  {
    title: "Compilare la richiesta (IR)",
    who: "Chi apre la IR: Budget Holder o PM",
    text: [
      "Compila progetto, linea di budget, descrizione e importo, e scegli la procedura: la scegli tu, non viene proposta in base all'importo (segue la linea di budget del progetto).",
      "Scegliere Single Quotation per un importo da Three Quotations è una deroga: serve il motivo, la data e firmano sia CAR sia RAC.",
      "Indica chi deve approvare: ogni spesa ha l'approvazione dell'amministrazione (CAR o RAC); sopra l'acquisto diretto firma anche il PM. Chi è scelto riceve subito una email.",
    ],
  },
  {
    title: "Approvazione della IR",
    who: "CAR o RAC (e PM se richiesto)",
    text: [
      "Gli approvatori ricevono l'email, aprono la richiesta e firmano. Nessuno può firmare una richiesta che ha aperto lui.",
      "Chi ha aperto la IR riceve una email a ogni firma e quando l'approvazione è completa.",
    ],
  },
  {
    title: "Offerte e vincitore",
    who: "Chi ha aperto la IR",
    text: [
      "Per Single Quotation, Three Quotations, Simplified Procedure e Tender inserisci fornitore e importo di ogni offerta nella scheda «Procedure files», subito sotto la cartella 03 Quotations received. Il numero minimo è indicato sopra l'elenco.",
      "Premi «Close offer collection» e scegli il vincitore. L'acquisto diretto non ha offerte: il fornitore si scrive nella richiesta.",
    ],
  },
  {
    title: "Documenti nelle cartelle",
    who: "Chi ha aperto la IR",
    text: [
      "Carica i file nelle cartelle della scheda «Procedure files». La 02 Quotations request è obbligatoria (non per l'acquisto diretto); la 04 Comparative Bid serve solo per Three Quotations; 05, 06 e 08 sono facoltative.",
      "Sono accettati PDF, immagini, Word, Excel, email salvate (.eml, .msg) e ZIP, fino a 20 MB. Il pulsante «Preview» mostra PDF, immagini, Word ed Excel senza scaricarli.",
      "La cartella 07 Invoice non si carica qui: si riempie da sola (passo 5).",
    ],
  },
  {
    title: "Fattura",
    who: "Amministrazione (Elisa)",
    text: [
      "Quando arriva la fattura, l'amministrazione la registra nella sezione Invoices con numero IR e protocollo e carica il file.",
      "La fattura compare da sola nella cartella 07 della IR, con il protocollo. Chi ha aperto la IR riceve una email: può procedere con la richiesta di pagamento.",
    ],
  },
  {
    title: "Autorizzazione al pagamento",
    who: "Chi ha aperto la IR; approva CAR o RAC",
    text: [
      "Con le cartelle obbligatorie complete, premi «Go to payment» (sopra la cartella 10) e compila l'autorizzazione: importo, beneficiario, IBAN. La valuta è sempre quella della IR.",
      "CAR o RAC approvano; chi l'ha preparata e Contracts ricevono l'email. Per un pagamento a rate usa «+ Another payment authorization» in fondo alla pagina.",
      "L'amministrazione paga e carica la prova di pagamento nella cartella 10 con il protocollo della fattura: chi ha aperto la IR riceve la email «payment made». Una fattura può essere pagata in più parti: i versamenti si registrano nelle Invoices.",
    ],
  },
  {
    title: "Chiusura e archiviazione",
    who: "Amministrazione (CAR, RAC o Contracts)",
    text: [
      "A pagamenti completati, l'amministrazione preme «Close procedure and archive». I file vengono spostati sul server entro pochi minuti e tolti dal PAS.",
      "Nell'elenco Requests la IR passa da «Closed · awaiting archive» a «Closed · archived»: il filtro Stage permette di vedere quelle ancora da archiviare.",
    ],
  },
];

/** Guide of the payment-only requests (no IR). */
const PAYMENT_STEPS: Step[] = [
  {
    title: "Quando usarla",
    who: "Chi apre la richiesta: Budget Holder o PM",
    text: [
      "Per le spese che non richiedono una IR ma chiedono l'autorizzazione al pagamento: utenze, assicurazioni, abbonamenti annuali, voli e biglietti già decisi. Non c'è un fornitore da scegliere.",
      "Per gli acquisti in cui si confrontano fornitori usa una richiesta normale (IR). I viaggi con lettera di incarico e nota spese restano nel modulo Trasferte.",
    ],
  },
  {
    title: "Compilare la richiesta",
    who: "Chi apre la richiesta",
    text: [
      "Scegli la categoria, il progetto (o costo di coordinamento), la linea di budget, il fornitore, la descrizione e l'importo. La richiesta prende un numero tipo 1/PAY-IT e nasce già nella fase di pagamento.",
      "Indica chi autorizza il pagamento: CAR o RAC per ogni importo (solo RAC per i costi di coordinamento); sopra 200 euro anche il PM, che firma per primo, e le due persone devono essere diverse. Non puoi essere approvatore di una tua richiesta.",
    ],
  },
  {
    title: "Autorizzazione al pagamento",
    who: "Chi ha aperto la richiesta; approvano CAR o RAC (e PM)",
    text: [
      "Dalla scheda della richiesta compili l'autorizzazione (modulo PR04.AA05): beneficiario, importo, modalità di pagamento. Gli approvatori ricevono l'email.",
      "Se la fattura non c'è ancora, spunta «Advance payment» e carica prima il preventivo o la conferma d'ordine nella cartella 03 Quotations received: la fattura va collegata entro 30 giorni.",
      "Quando tutte le firme sono date la richiesta si chiude da sola.",
    ],
  },
  {
    title: "Fattura, prova di pagamento e archiviazione",
    who: "Amministrazione (CAR, RAC o Contracts)",
    text: [
      "Carica la fattura (07) e la prova di pagamento (10), poi premi «Close procedure and archive»: i file vengono spostati sul server entro pochi minuti.",
    ],
  },
];

/** Which step a request is in, from its stage (null: not shown). */
export function stepForStage(stage: string): number | null {
  switch (stage) {
    case "request":
      return 0;
    case "ir_auth":
      return 1;
    case "offers":
    case "winner":
      return 2;
    case "documents":
      return 3;
    case "payment":
      return 5;
    case "completed":
      return 6;
    default:
      return null;
  }
}

/** "?" button that opens the step-by-step guide of the procedure, in Italian. */
export default function ProcedureGuide({ currentStage, paymentOnly = false }: { currentStage?: string; paymentOnly?: boolean }) {
  const [open, setOpen] = useState(false);
  const steps = paymentOnly ? PAYMENT_STEPS : STEPS;
  // payment-only: the request starts at step 2 (compile) and goes to payment (3) and closing (4)
  const current = currentStage
    ? paymentOnly
      ? ({ request: 1, payment: 2, completed: 3 } as Record<string, number>)[currentStage] ?? null
      : stepForStage(currentStage)
    : null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Come funziona la procedura, passo per passo"
        aria-label="Guida alla procedura"
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 7,
          border: "none",
          borderRadius: 999,
          padding: "6px 14px 6px 8px",
          fontSize: 14,
          fontWeight: 600,
          cursor: "pointer",
          background: "var(--navy)",
          color: "#fff",
          boxShadow: "0 1px 4px rgba(0,0,0,0.25)",
          flexShrink: 0,
        }}
      >
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            width: 22,
            height: 22,
            borderRadius: "50%",
            background: "#fff",
            color: "var(--navy)",
            fontWeight: 800,
            fontSize: 14,
          }}
        >
          ?
        </span>
        Guida
      </button>
      {open && (
        <div
          onClick={() => setOpen(false)}
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ background: "#fff", borderRadius: 10, width: "min(720px, 100%)", maxHeight: "90vh", display: "flex", flexDirection: "column", overflow: "hidden" }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 16px", borderBottom: "1px solid var(--line)" }}>
              <b style={{ fontSize: 15 }}>{paymentOnly ? "Come funziona la richiesta «Solo pagamento»" : "Come funziona la procedura"}</b>
              <button type="button" className="primary" onClick={() => setOpen(false)}>
                Chiudi
              </button>
            </div>
            <div style={{ overflow: "auto", padding: "8px 16px 16px" }}>
              {steps.map((s, i) => (
                <div
                  key={s.title}
                  style={{
                    padding: "10px 12px",
                    margin: "8px 0",
                    borderRadius: 8,
                    border: i === current ? "1.5px solid var(--navy)" : "1px solid var(--line)",
                    background: i === current ? "var(--navy-soft)" : "transparent",
                  }}
                >
                  <div style={{ fontWeight: 600, fontSize: 14 }}>
                    {i + 1}. {s.title}
                    {i === current && <span style={{ marginLeft: 8, fontSize: 12, color: "var(--navy)" }}>← siete qui</span>}
                  </div>
                  <div style={{ fontSize: 12, color: "var(--ink-soft)", margin: "2px 0 6px" }}>Chi: {s.who}</div>
                  {s.text.map((t, j) => (
                    <p key={j} style={{ fontSize: 13, margin: "4px 0", lineHeight: 1.5 }}>
                      {t}
                    </p>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
