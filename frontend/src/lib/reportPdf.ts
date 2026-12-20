import type { Content, TDocumentDefinitions } from "pdfmake/interfaces"
import pdf from "pdfmake/build/pdfmake"

export type Entry = { when: string; place: string; title: string; description: string; author: string; photo?: Blob }
export async function picture(file: Blob) {
  const bitmap = await createImageBitmap(file)
  const canvas = document.createElement("canvas")
  const ratio = Math.min(1, 1500 / Math.max(bitmap.width, bitmap.height))
  canvas.width = Math.max(1, Math.round(bitmap.width * ratio))
  canvas.height = Math.max(1, Math.round(bitmap.height * ratio))
  const ctx = canvas.getContext("2d")!
  ctx.fillStyle = "white"
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return canvas.toDataURL("image/jpeg", 0.85)
}
export async function makeReport(rows: Entry[], project: string, period: string, company: string, logo?: File) {
  const photos = !!rows[0].photo
  const heading = photos ? "Фотоотчёт" : "Журнал выполненных работ"
  const content: Content[] = [
    { text: heading, fontSize: 23, bold: true, color: "#123047" },
    { text: project + "   /   " + period, margin: [0, 6, 0, 20], color: "#32665f" },
  ]
  if (photos) {
    for (const [index, r] of rows.entries()) {
      content.push({
        stack: [
          { text: r.place, fontSize: 16, bold: true },
          { text: r.when + "   ·   " + r.author, color: "#416170", margin: [0, 6, 0, 14] },
          { image: await picture(r.photo!), fit: [511, 435], alignment: "center" },
          { text: r.title, bold: true, margin: [0, 14, 0, 6], fontSize: 14 },
          { text: r.description, lineHeight: 1.28 },
        ],
        pageBreak: index ? "before" : undefined,
      })
    }
  } else {
    content.push({
      table: {
        headerRows: 1,
        widths: [74, 110, "*", 85],
        body: [
          ["Дата", "Место", "Выполнено", "Исполнитель"].map((text) => ({
            text,
            bold: true,
            fillColor: "#123047",
            color: "white",
            margin: [0, 6, 0, 6],
          })),
          ...rows.map((r) => [r.when, r.place, r.title + "\n" + r.description, r.author]),
        ],
      },
      layout: "lightHorizontalLines",
      fontSize: 10,
      lineHeight: 1.3,
    })
  }
  const definition: TDocumentDefinitions = {
    pageSize: "A4",
    pageMargins: [42, 82, 42, 55],
    content,
    header: {
      columns: [
        ...(logo ? [{ image: await picture(logo), fit: [72, 40] as [number, number], width: 84 }] : []),
        { text: company || "Электромонтаж", bold: true, fontSize: 14, color: "#096762" },
      ],
      margin: [42, 24, 42, 0],
    },
    footer: (n, total) => ({
      text: heading + "     /     " + n + " из " + total,
      alignment: "right",
      margin: [0, 10, 42, 0],
      fontSize: 9,
      color: "#496377",
    }),
  }
  const { default: fonts } = await import("pdfmake/build/vfs_fonts")
  pdf.createPdf(definition, undefined, undefined, fonts).download(heading + ".pdf")
}
