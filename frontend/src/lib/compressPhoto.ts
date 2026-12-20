// Копия библиотеки для фонового потока, чтобы экран не подвисал во время сжатия.
// По умолчанию библиотека скачивает её с внешнего сервера, а в подвале интернета нет.
import workerLibUrl from "browser-image-compression/dist/browser-image-compression.js?url"

// Уменьшает фото перед сохранением: примерно до 500 КБ, не больше 1920 px по длинной стороне.
// Если фоновый поток не запустится, библиотека сама выполнит сжатие в основном потоке.
export async function compressPhoto(file: File): Promise<File> {
  if (!file.size) throw new Error("Пустой файл")
  try {
    // Библиотека нужна только здесь, поэтому загружаем её при первом сжатии, а не при запуске.
    const { default: imageCompression } = await import("browser-image-compression")
    const compressed = await imageCompression(file, {
      maxSizeMB: 0.5,
      maxWidthOrHeight: 1920,
      // Ради размера файла снижаем качество, а не разрешение: иначе на снимках
      // перестанут читаться мелкие надписи на кабелях и щитах.
      alwaysKeepResolution: true,
      initialQuality: 0.8,
      fileType: "image/jpeg",
      useWebWorker: true,
      libURL: new URL(workerLibUrl, location.origin).href,
    })
    // Имя с понятным расширением: исходные имена с телефона бывают любыми.
    if (!compressed.size || compressed.size > 10 * 1024 * 1024 || compressed.type !== "image/jpeg")
      throw new Error("Ошибка сжатия")
    return new File([compressed], "photo.jpg", { type: "image/jpeg", lastModified: file.lastModified })
  } catch (error) {
    // Файл камеры может быть временным. Копируем байты до закрытия формы.
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024) throw error
    const copy = new File([await file.arrayBuffer()], file.name, { type: file.type, lastModified: file.lastModified })
    const url = URL.createObjectURL(copy)
    try {
      const image = new Image()
      image.src = url
      await image.decode()
      return copy
    } finally {
      URL.revokeObjectURL(url)
    }
  }
}
