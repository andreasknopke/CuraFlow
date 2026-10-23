/**
 * CuraFlow — Excel-Download
 *
 * Der Export-Endpunkt liefert die Arbeitsmappe base64-kodiert; Wochenplan und
 * Dienstbesetzung laden sie mit derselben Logik herunter.
 *
 * @module utils/excelDownload
 */

const XLSX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Decode the base64 payload from `/api/schedule/export` and save it. */
export const downloadExcelFile = (base64: string, fileName: string): void => {
    const byteCharacters = atob(base64);
    const byteNumbers = new Array<number>(byteCharacters.length);
    for (let i = 0; i < byteCharacters.length; i += 1) {
        byteNumbers[i] = byteCharacters.charCodeAt(i);
    }

    const blob = new Blob([new Uint8Array(byteNumbers)], { type: XLSX_MIME_TYPE });
    const url = window.URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    window.URL.revokeObjectURL(url);
    anchor.remove();
};
