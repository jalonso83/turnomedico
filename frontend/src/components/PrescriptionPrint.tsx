import { ageFromBirthDate, formatCalendarDate } from "@/lib/dates";

/** Datos del médico que lleva el membrete. Vienen de su perfil. */
export interface PrescriptionDoctor {
  name: string;
  specialty: string | null;
  subspecialty: string | null;
  /** Exequátur. */
  licenseNumber: string | null;
  phone: string | null;
  alternatePhone: string | null;
  consultorioName: string | null;
  address: string | null;
  floor: string | null;
  sector: string | null;
  city: string | null;
}

interface PrescriptionItem {
  drug: string;
  dose: string;
  frequency: string;
  duration: string;
  instructions: string;
}

const DETAILS = [
  ["dose", "Dosis"],
  ["frequency", "Frecuencia"],
  ["duration", "Duración"],
] as const;

/**
 * Es una tabla para que el membrete y la firma se repitan si la receta ocupa
 * más de una hoja. El margen de la hoja va en cero y lo pone el contenido: así
 * el navegador no agrega su fecha ni la dirección web.
 */
const STYLES = `
@media print {
  @page { margin: 0; }
  .rx { width: 100%; height: 99.5vh; border-collapse: collapse; color: #1f2937; font-size: 11pt; line-height: 1.45;
    -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .rx td { padding: 0 15mm; }
  .rx-body > td { height: 100%; vertical-align: top; }
  .rx-head { display: flex; align-items: center; gap: 5mm; padding: 11mm 0 5mm; border-bottom: 0.7mm solid #1B3A6B; }
  .rx-symbol { height: 21mm; width: auto; flex: none; }
  .rx-name { font-size: 17pt; font-weight: 700; line-height: 1.2; color: #1B3A6B; }
  .rx-specialty { font-size: 11pt; font-weight: 600; color: #17807f; }
  .rx-small { font-size: 9pt; color: #4b5563; }
  .rx-office { margin-left: auto; max-width: 42%; text-align: right; }
  .rx-office strong { color: #1B3A6B; font-size: 10pt; }
  .rx-patient { display: flex; flex-wrap: wrap; gap: 0.5mm 8mm; margin: 4mm 0 6mm; padding: 2.5mm 4mm; background: #eef4fa;
    border-radius: 1.5mm; font-size: 10pt; }
  .rx-date { margin-left: auto; }
  .rx-break { flex-basis: 100%; }
  .rx-patient strong { color: #1B3A6B; }
  .rx-title { display: flex; align-items: baseline; gap: 3mm; margin-bottom: 3mm; color: #1B3A6B; }
  .rx-title span { font: 700 25pt/1 Georgia, "Times New Roman", serif; }
  .rx-title h1 { font-size: 13pt; font-weight: 700; }
  .rx-item { display: flex; gap: 4mm; padding: 3mm 0; border-bottom: 0.25mm solid #d6dee8; break-inside: avoid; }
  .rx-number { flex: none; width: 6.5mm; height: 6.5mm; border-radius: 50%; background: #1B3A6B; color: #fff; font-size: 9pt;
    font-weight: 700; line-height: 6.5mm; text-align: center; }
  .rx-drug { font-size: 12pt; font-weight: 700; color: #111827; }
  .rx-details { display: flex; flex-wrap: wrap; gap: 0 7mm; font-size: 10.5pt; }
  .rx-details b { font-weight: 600; color: #4b5563; }
  .rx-notes { margin-top: 6mm; padding-left: 4mm; border-left: 0.8mm solid #2ABFBF; }
  .rx-notes h2 { font-size: 11pt; font-weight: 700; color: #1B3A6B; break-after: avoid; }
  .rx-short { break-inside: avoid; }
  .rx-text { white-space: pre-wrap; overflow-wrap: anywhere; }
  .rx-sign { width: 75mm; margin: 20mm 0 7mm auto; padding-top: 1.5mm; border-top: 0.35mm solid #1f2937; text-align: center;
    font-size: 9pt; break-inside: avoid; }
  .rx-sign strong { display: block; font-size: 10pt; }
  .rx-foot { padding: 2.5mm 0 8mm; border-top: 0.35mm solid #1B3A6B; text-align: center; font-size: 8.5pt; color: #4b5563; }
  .rx-mark { position: fixed; top: 50%; left: 50%; height: 120mm; max-height: 50vh; width: auto; transform: translate(-50%, -45%);
    opacity: 0.06; }
}
/* Media carta: más compacto, y el membrete tiene que ocupar menos de un cuarto
   de la hoja para que el navegador lo repita en las siguientes. */
@media print and (max-width: 170mm) {
  .rx { font-size: 9.5pt; line-height: 1.35; }
  .rx td { padding: 0 10mm; }
  .rx-head { gap: 3mm; padding: 7mm 0 2.5mm; }
  .rx-symbol { height: 16mm; }
  .rx-name { font-size: 13pt; }
  .rx-specialty { font-size: 9pt; }
  .rx-small, .rx-office strong { font-size: 8pt; }
  .rx-patient { margin: 2.5mm 0 3.5mm; padding: 1.5mm 3mm; gap: 0 6mm; font-size: 8.5pt; }
  .rx-title { margin-bottom: 1mm; }
  .rx-title span { font-size: 18pt; }
  .rx-title h1 { font-size: 11pt; }
  .rx-item { padding: 2mm 0; gap: 3mm; }
  .rx-drug { font-size: 10.5pt; }
  .rx-details { font-size: 9pt; gap: 0 5mm; }
  .rx-notes { margin-top: 3.5mm; }
  .rx-notes h2 { font-size: 10pt; }
  .rx-sign { width: 60mm; margin: 14mm 0 4mm auto; }
  .rx-foot { padding: 2mm 0 6mm; font-size: 7.5pt; }
}`;

/** Como imagen y no como SVG en línea: Chrome no lo repite en cada hoja. */
function RodOfAsclepius({ className }: { className: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img className={className} src="/vara-esculapio.svg" alt="" />;
}

/** Dirección en una línea, sin repetir ciudad o sector si ya están escritos. */
function fullAddress({ floor, address, sector, city }: PrescriptionDoctor): string {
  const parts: string[] = [];
  for (const part of [floor, address, sector, city]) {
    const text = part?.trim();
    if (text && !parts.join(", ").toLowerCase().includes(text.toLowerCase())) parts.push(text);
  }
  return parts.join(", ");
}

export default function PrescriptionPrint({
  doctor,
  patient,
  date,
  items,
  notes,
}: {
  doctor: PrescriptionDoctor;
  patient: { name: string; cedula: string | null; dateOfBirth: string | null };
  date: string;
  items: PrescriptionItem[];
  notes: string;
}) {
  const age = ageFromBirthDate(patient.dateOfBirth);
  const phones = [doctor.phone, doctor.alternatePhone].filter(Boolean);
  const address = fullAddress(doctor);
  // Sin exequátur en el perfil queda la línea para escribirlo a mano.
  const license = `Exequátur: ${doctor.licenseNumber?.trim() || "______________"}`;

  return (
    <>
      <style>{STYLES}</style>
      <RodOfAsclepius className="rx-mark" />
      <table className="rx">
        <thead>
          <tr>
            <td>
              <div className="rx-head">
                <RodOfAsclepius className="rx-symbol" />
                <div>
                  <p className="rx-name">{doctor.name}</p>
                  <p className="rx-specialty">
                    {[doctor.specialty, doctor.subspecialty].filter(Boolean).join(" · ")}
                  </p>
                  <p className="rx-small">{license}</p>
                </div>
                <div className="rx-office rx-small">
                  {doctor.consultorioName && <strong>{doctor.consultorioName}</strong>}
                  {phones.map((phone) => (
                    <p key={phone}>Tel. {phone}</p>
                  ))}
                </div>
              </div>
              <div className="rx-patient">
                <span><strong>Paciente:</strong> {patient.name}</span>
                <span className="rx-date">
                  <strong>Fecha:</strong>{" "}
                  {formatCalendarDate(date, { year: "numeric", month: "long", day: "numeric" })}
                </span>
                {(patient.cedula || age !== null) && <span className="rx-break" />}
                {patient.cedula && <span><strong>Cédula:</strong> {patient.cedula}</span>}
                {age !== null && (
                  <span><strong>Edad:</strong> {age} {age === 1 ? "año" : "años"}</span>
                )}
              </div>
            </td>
          </tr>
        </thead>
        <tbody>
          <tr className="rx-body">
            <td>
              <div className="rx-title">
                <span>℞</span>
                <h1>Receta médica</h1>
              </div>
              {items.map((item, i) => (
                <div key={i} className="rx-item">
                  <span className="rx-number">{i + 1}</span>
                  <div>
                    <p className="rx-drug">{item.drug}</p>
                    <p className="rx-details">
                      {DETAILS.map(
                        ([key, label]) =>
                          item[key].trim() && (
                            <span key={key}>
                              <b>{label}:</b> {item[key]}
                            </span>
                          )
                      )}
                    </p>
                    {item.instructions.trim() && <p className="rx-text">{item.instructions}</p>}
                  </div>
                </div>
              ))}
              {notes.trim() && (
                <div className={`rx-notes ${notes.length < 600 ? "rx-short" : ""}`}>
                  <h2>Indicaciones</h2>
                  <p className="rx-text">{notes}</p>
                </div>
              )}
            </td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <td>
              <div className="rx-sign">
                <strong>{doctor.name}</strong>
                Firma y sello
              </div>
              <div className="rx-foot">{address || doctor.consultorioName}</div>
            </td>
          </tr>
        </tfoot>
      </table>
    </>
  );
}
