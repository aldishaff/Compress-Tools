
"use strict";

// ==========================================
// CONFIGURATION
// ==========================================

pdfjsLib.GlobalWorkerOptions.workerSrc =
    "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

const PDFLib = window.PDFLib;

const $ = id => document.getElementById(id);

let photoBlob = null;
let pdfBlob = null;
let jpgPdfBlob = null;
let zipBlob = null;

let photoPreviewURL = null;

const MAX_ATTEMPTS = 50;


// ==========================================
// HELPER FUNCTIONS
// ==========================================

// Format ukuran file
function formatSize(bytes) {
    return (bytes / 1024).toFixed(2) + " KB";
}

// Ambil target ukuran dari input
function getTargetSize(id) {
    const value = Number($(id).value);

    if (!Number.isFinite(value) || value <= 0) {
        throw new Error("Masukkan ukuran target yang valid.");
    }

    return value * 1024;
}

// Menampilkan status
function showStatus(message) {
    $("status").textContent = message;
}

// Menampilkan hasil
function showResult(id) {
    $(id).classList.remove("hidden");
}

// Download file
function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");

    link.href = url;
    link.download = filename;

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Mengubah canvas menjadi JPEG
function canvasToBlob(canvas, quality) {
    return new Promise((resolve, reject) => {
        canvas.toBlob(blob => {
            if (blob) {
                resolve(blob);
            } else {
                reject(new Error("Gagal membuat gambar."));
            }
        }, "image/jpeg", quality);
    });
}

// Validasi PDF
function isPDF(file) {
    return file &&
        (file.type === "application/pdf" ||
        file.name.toLowerCase().endsWith(".pdf"));
}

// Validasi gambar
function isImage(file) {
    return file &&
        ["image/jpeg", "image/png", "image/webp"].includes(file.type);
}


// ==========================================
// NAVIGATION TAB
// ==========================================

document.querySelectorAll(".tab").forEach(tab => {

    tab.addEventListener("click", () => {

        document.querySelectorAll(".tab").forEach(item => {
            item.classList.remove("active");
        });

        document.querySelectorAll(".tool").forEach(item => {
            item.classList.remove("active");
        });

        tab.classList.add("active");

        $(tab.dataset.target).classList.add("active");

        showStatus("");

    });

});


// ==========================================
// 1. COMPRESS FOTO
// ==========================================

async function compressPhoto(image, maxSize) {

    let quality = 0.9;
    let scale = 1;

    let bestBlob = null;

    for (let i = 0; i < MAX_ATTEMPTS; i++) {

        const canvas = document.createElement("canvas");

        canvas.width = Math.max(
            1,
            Math.round(image.width * scale)
        );

        canvas.height = Math.max(
            1,
            Math.round(image.height * scale)
        );

        const ctx = canvas.getContext("2d");

        // Background putih untuk PNG transparan
        ctx.fillStyle = "#ffffff";

        ctx.fillRect(
            0,
            0,
            canvas.width,
            canvas.height
        );

        ctx.drawImage(
            image,
            0,
            0,
            canvas.width,
            canvas.height
        );

        const blob = await canvasToBlob(canvas, quality);

        if (!bestBlob || blob.size < bestBlob.size) {
            bestBlob = blob;
        }

        canvas.width = 0;
        canvas.height = 0;

        if (blob.size <= maxSize) {
            return {
                blob,
                reached: true
            };
        }

        // Turunkan kualitas terlebih dahulu
        if (quality > 0.35) {

            quality = Math.max(0.35, quality - 0.1);

        } else {

            // Jika kualitas sudah rendah,
            // kurangi resolusi foto.
            scale *= 0.85;

            quality = 0.75;

        }

    }

    return {
        blob: bestBlob,
        reached: bestBlob.size <= maxSize
    };

}


$("photoInput").addEventListener("change", async function () {

    const file = this.files[0];

    if (!file) return;

    $("photoResult").classList.add("hidden");

    try {

        if (!isImage(file)) {
            throw new Error("Format foto tidak didukung.");
        }

        const maxSize = getTargetSize("photoTarget");

        showStatus("Sedang mengompres foto...");

        const image = new Image();

        const originalURL = URL.createObjectURL(file);

        image.src = originalURL;

        await new Promise((resolve, reject) => {

            image.onload = resolve;
            image.onerror = reject;

        });

        const result = await compressPhoto(image, maxSize);

        photoBlob = result.blob;

        if (photoPreviewURL) {
            URL.revokeObjectURL(photoPreviewURL);
        }

        photoPreviewURL = URL.createObjectURL(photoBlob);

        $("photoPreview").src = photoPreviewURL;

        $("photoInfo").textContent =
            `Ukuran awal: ${formatSize(file.size)} | ` +
            `Ukuran hasil: ${formatSize(photoBlob.size)} | ` +
            `Target: ${formatSize(maxSize)}`;

        showResult("photoResult");

        if (result.reached) {

            showStatus("Berhasil! Target ukuran berhasil dicapai.");

        } else {

            showStatus(
                "Foto sudah dikompres, tetapi belum mencapai target. " +
                "Coba gunakan target yang lebih besar."
            );

        }

        URL.revokeObjectURL(originalURL);

    } catch (error) {

        console.error(error);

        showStatus(error.message);

    }

});


$("photoDownload").addEventListener("click", () => {

    if (photoBlob) {
        downloadBlob(photoBlob, "foto-compressed.jpg");
    }

});


// ==========================================
// 2. COMPRESS PDF
// ==========================================

// Catatan:
// Metode ini merender setiap halaman PDF
// menjadi JPEG lalu menyusun PDF baru.
// Teks dan elemen PDF asli tidak dipertahankan.

async function createCompressedPDF(pdfData, scale, quality) {

    const source = await pdfjsLib.getDocument({
        data: new Uint8Array(pdfData.slice(0))
    }).promise;

    const output = await PDFLib.PDFDocument.create();

    for (let i = 1; i <= source.numPages; i++) {

        const page = await source.getPage(i);

        const originalViewport = page.getViewport({
            scale: 1
        });

        const viewport = page.getViewport({
            scale: scale
        });

        const canvas = document.createElement("canvas");

        canvas.width = Math.max(
            1,
            Math.round(viewport.width)
        );

        canvas.height = Math.max(
            1,
            Math.round(viewport.height)
        );

        const ctx = canvas.getContext("2d");

        ctx.fillStyle = "#ffffff";

        ctx.fillRect(
            0,
            0,
            canvas.width,
            canvas.height
        );

        await page.render({

            canvasContext: ctx,

            viewport: viewport

        }).promise;

        const jpgBlob = await canvasToBlob(
            canvas,
            quality
        );

        const jpgBytes = await jpgBlob.arrayBuffer();

        const embeddedImage = await output.embedJpg(jpgBytes);

        const pdfPage = output.addPage([
            originalViewport.width,
            originalViewport.height
        ]);

        pdfPage.drawImage(embeddedImage, {

            x: 0,
            y: 0,

            width: originalViewport.width,
            height: originalViewport.height

        });

        // Membersihkan memori canvas
        canvas.width = 0;
        canvas.height = 0;

        page.cleanup();

    }

    const pdfBytes = await output.save({
        useObjectStreams: true
    });

    await source.destroy();

    return new Blob([pdfBytes], {
        type: "application/pdf"
    });

}


$("pdfInput").addEventListener("change", async function () {

    const file = this.files[0];

    if (!file) return;

    $("pdfResult").classList.add("hidden");

    try {

        if (!isPDF(file)) {
            throw new Error("Pilih file PDF yang valid.");
        }

        const maxSize = getTargetSize("pdfTarget");

        showStatus("Membaca file PDF...");

        const data = await file.arrayBuffer();

        // Pengaturan kompresi bertahap
        const settings = [

            [1.5, 0.85],
            [1.2, 0.75],
            [1.0, 0.65],
            [0.8, 0.55],
            [0.65, 0.45],
            [0.5, 0.35],
            [0.35, 0.25]

        ];

        let bestBlob = null;

        let reached = false;

        for (let i = 0; i < settings.length; i++) {

            const [scale, quality] = settings[i];

            showStatus(
                `Mengompres PDF... Percobaan ${i + 1} dari ${settings.length}`
            );

            const result = await createCompressedPDF(
                data,
                scale,
                quality
            );

            if (!bestBlob || result.size < bestBlob.size) {
                bestBlob = result;
            }

            if (result.size <= maxSize) {

                bestBlob = result;

                reached = true;

                break;

            }

        }

        pdfBlob = bestBlob;

        $("pdfInfo").textContent =
            `Ukuran awal: ${formatSize(file.size)} | ` +
            `Ukuran hasil: ${formatSize(pdfBlob.size)} | ` +
            `Target: ${formatSize(maxSize)}`;

        showResult("pdfResult");

        if (reached) {

            showStatus("PDF berhasil dikompres sesuai target!");

        } else {

            showStatus(
                "PDF berhasil dikompres, tetapi target belum tercapai. " +
                "Coba naikkan ukuran target."
            );

        }

    } catch (error) {

        console.error(error);

        showStatus(
            "Gagal memproses PDF. Pastikan file tidak rusak atau terenkripsi."
        );

    }

});


$("pdfDownload").addEventListener("click", () => {

    if (pdfBlob) {
        downloadBlob(pdfBlob, "compressed.pdf");
    }

});



// ==========================================
// 3. JPG TO PDF - AUTO FIT
// ==========================================

$("jpgInput").addEventListener("change", async function () {

    const files = Array.from(this.files);

    if (!files.length) return;

    $("jpgResult").classList.add("hidden");

    try {

        if (files.some(file => file.type !== "image/jpeg")) {
            throw new Error("Gunakan file JPG atau JPEG saja.");
        }

        showStatus("Mengubah JPG menjadi PDF...");

        const pdf = await PDFLib.PDFDocument.create();

        for (let i = 0; i < files.length; i++) {

            showStatus(
                `Memproses foto ${i + 1} dari ${files.length}...`
            );

            const file = files[i];

            const image = await createImageBitmap(file);

            const canvas = document.createElement("canvas");

            canvas.width = image.width;
            canvas.height = image.height;

            const ctx = canvas.getContext("2d");

            ctx.drawImage(image, 0, 0);

            const blob = await canvasToBlob(canvas, 0.95);

            const bytes = await blob.arrayBuffer();

            const embedded = await pdf.embedJpg(bytes);

            // Ukuran halaman mengikuti ukuran foto
            const pageWidth = embedded.width;
            const pageHeight = embedded.height;

            const page = pdf.addPage([
                pageWidth,
                pageHeight
            ]);

            // Gambar memenuhi seluruh halaman
            page.drawImage(embedded, {
                x: 0,
                y: 0,
                width: pageWidth,
                height: pageHeight
            });

            canvas.width = 0;
            canvas.height = 0;

            image.close();

        }

        const bytes = await pdf.save();

        jpgPdfBlob = new Blob([bytes], {
            type: "application/pdf"
        });

        $("jpgInfo").textContent =
            `${files.length} foto berhasil dikonversi. ` +
            `Ukuran PDF: ${formatSize(jpgPdfBlob.size)}`;

        showResult("jpgResult");

        showStatus("JPG berhasil dikonversi menjadi PDF!");

    } catch (error) {

        console.error(error);
        showStatus(error.message);

    }

});

$("jpgDownload").addEventListener("click", () => {

    if (jpgPdfBlob) {
        downloadBlob(jpgPdfBlob, "hasil-konversi.pdf");
    }

});



$("jpgDownload").addEventListener("click", () => {

    if (jpgPdfBlob) {
        downloadBlob(jpgPdfBlob, "hasil-konversi.pdf");
    }

});



// ==========================================
// 4. PDF TO JPG - ORIGINAL PAGE SIZE
// ==========================================

$("convertInput").addEventListener("change", async function () {

    const file = this.files[0];

    if (!file) return;

    $("convertResult").classList.add("hidden");

    try {

        if (!isPDF(file)) {
            throw new Error("Pilih file PDF yang valid.");
        }

        showStatus("Membaca PDF...");

        const data = await file.arrayBuffer();

        const pdf = await pdfjsLib.getDocument({
            data: new Uint8Array(data)
        }).promise;

        const zip = new JSZip();

        const scale = 2;

        for (let i = 1; i <= pdf.numPages; i++) {

            showStatus(
                `Mengonversi halaman ${i} dari ${pdf.numPages}...`
            );

            const page = await pdf.getPage(i);

            // Mengikuti ukuran halaman PDF asli
            const viewport = page.getViewport({
                scale: scale
            });

            const canvas = document.createElement("canvas");

            canvas.width = Math.ceil(viewport.width);
            canvas.height = Math.ceil(viewport.height);

            const ctx = canvas.getContext("2d");

            // Background putih untuk hasil JPG
            ctx.fillStyle = "#ffffff";

            ctx.fillRect(
                0,
                0,
                canvas.width,
                canvas.height
            );

            await page.render({
                canvasContext: ctx,
                viewport: viewport
            }).promise;

            const blob = await canvasToBlob(
                canvas,
                0.95
            );

            zip.file(
                `halaman-${String(i).padStart(3, "0")}.jpg`,
                blob
            );

            canvas.width = 0;
            canvas.height = 0;

            page.cleanup();

        }

        await pdf.destroy();

        showStatus("Membuat file ZIP...");

        zipBlob = await zip.generateAsync({
            type: "blob",
            compression: "DEFLATE",
            compressionOptions: {
                level: 6
            }
        });

        $("convertInfo").textContent =
            `${pdf.numPages} halaman berhasil dikonversi. ` +
            `Ukuran ZIP: ${formatSize(zipBlob.size)}`;

        showResult("convertResult");

        showStatus("PDF berhasil dikonversi menjadi JPG!");

    } catch (error) {

        console.error(error);

        showStatus("Gagal mengonversi PDF.");

    }

});

$("convertDownload").addEventListener("click", () => {

    if (zipBlob) {
        downloadBlob(zipBlob, "hasil-pdf-to-jpg.zip");
    }

});



// ==========================================
// END SCRIPT
// ==========================================

console.log("Compress Tools berhasil dijalankan!");
