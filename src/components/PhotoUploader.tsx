import React, { useRef, useState } from "react";
import {
  AlertCircle,
  Camera,
  ImagePlus,
  UploadCloud,
  X,
  ZoomIn,
} from "lucide-react";
import { Language, UploadedPhoto } from "../types/claims";
import { UI_TEXT } from "../i18n/translations";
import { compressImageFile, isImageFile } from "../utils/imageCompression";

interface PhotoUploaderProps {
  lang: Language;
  photos: UploadedPhoto[];
  onChange: React.Dispatch<React.SetStateAction<UploadedPhoto[]>>;
  maxPhotos?: number;
}

export const PhotoUploader: React.FC<PhotoUploaderProps> = ({
  lang,
  photos,
  onChange,
  maxPhotos = 8,
}) => {
  const t = UI_TEXT[lang];
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [isCompressing, setIsCompressing] = useState(false);
  const [warningMsg, setWarningMsg] = useState<string | null>(null);
  const [previewPhoto, setPreviewPhoto] = useState<UploadedPhoto | null>(null);

  const processFiles = async (fileList: FileList | File[]) => {
    setWarningMsg(null);
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const validImages = incoming.filter(isImageFile);
    if (validImages.length < incoming.length) {
      setWarningMsg(t.invalidFileWarning);
    }
    if (validImages.length === 0) return;

    const remainingSlots = maxPhotos - photos.length;
    if (remainingSlots <= 0) {
      setWarningMsg(t.maxPhotosWarning);
      return;
    }

    const filesToProcess = validImages.slice(0, remainingSlots);
    if (validImages.length > remainingSlots) {
      setWarningMsg(t.maxPhotosWarning);
    }

    setIsCompressing(true);
    try {
      const settled = await Promise.allSettled(
        filesToProcess.map((file) => compressImageFile(file))
      );
      const newlyCompressed: UploadedPhoto[] = [];
      let failedCount = 0;

      for (const res of settled) {
        if (res.status === "fulfilled") {
          newlyCompressed.push(res.value);
        } else {
          failedCount += 1;
        }
      }

      if (newlyCompressed.length > 0) {
        onChange((prev) => [...prev, ...newlyCompressed].slice(0, maxPhotos));
      }

      if (failedCount > 0) {
        setWarningMsg(
          lang === "my"
            ? `ဓာတ်ပုံ ${failedCount} ပုံ ဖတ်ရှု၍မရပါ။`
            : `Could not process ${failedCount} photo(s).`
        );
      }
    } finally {
      setIsCompressing(false);
    }
  };

  const handleGalleryChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = "";
    if (files.length > 0) {
      void processFiles(files);
    }
  };

  const handleCameraChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = "";
    if (files.length > 0) {
      void processFiles(files);
    }
  };

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      void processFiles(e.dataTransfer.files);
    }
  };

  const triggerGalleryPicker = () => {
    if (isFull || isCompressing) return;
    galleryInputRef.current?.click();
  };

  const triggerCameraPicker = () => {
    if (isFull || isCompressing) return;
    cameraInputRef.current?.click();
  };

  const removePhoto = (id: string) => {
    setWarningMsg(null);
    onChange((prev) => prev.filter((p) => p.id !== id));
  };

  const updateAngleNote = (id: string, note: string) => {
    onChange((prev) =>
      prev.map((p) => (p.id === id ? { ...p, angleNote: note } : p))
    );
  };

  const isFull = photos.length >= maxPhotos;

  return (
    <section className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-[0_1px_3px_rgba(11,31,38,0.04)]">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3.5">
        <div>
          <h2 className="text-base font-semibold text-[#0B2229]">
            {t.photosHeading}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">{t.photosSub}</p>
        </div>
        <span className="text-xs font-semibold text-[#0F766E] font-mono-tabular">
          {photos.length} / {maxPhotos} {t.photoCountLabel}
        </span>
      </div>

      {/* Standalone hidden inputs — triggered strictly via button.onClick without <label> wrappers */}
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        multiple
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={handleGalleryChange}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={handleCameraChange}
      />

      {/* Explicit <button> Triggers for Gallery & Camera */}
      <div className="grid grid-cols-2 gap-2.5 mb-3">
        <button
          type="button"
          disabled={isFull || isCompressing}
          onClick={triggerGalleryPicker}
          className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-[#FAFBFC] text-[#0B2229] text-sm font-semibold hover:bg-teal-50/50 hover:border-teal-700/30 active:scale-[0.99] transition-all disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
        >
          <ImagePlus className="w-4 h-4 text-[#0F766E] shrink-0" />
          <span className="truncate">{t.btnGallery}</span>
        </button>

        <button
          type="button"
          disabled={isFull || isCompressing}
          onClick={triggerCameraPicker}
          className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-[#FAFBFC] text-[#0B2229] text-sm font-semibold hover:bg-teal-50/50 hover:border-teal-700/30 active:scale-[0.99] transition-all disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Camera className="w-4 h-4 text-[#0F766E] shrink-0" />
          <span className="truncate">{t.btnCamera}</span>
        </button>
      </div>

      {/* Pure Drag & Drop Zone with explicit inner Browse Files button (no nested click conflict) */}
      <div
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`rounded-xl border border-dashed px-4 py-4 text-center transition-colors ${
          isDragging
            ? "border-[#0F766E] bg-teal-50/70"
            : isFull
            ? "border-slate-200 bg-slate-50 opacity-60"
            : "border-slate-300/90 bg-[#F7F9FA]"
        }`}
      >
        <UploadCloud
          className={`w-6 h-6 mx-auto mb-1.5 ${
            isDragging ? "text-[#0F766E]" : "text-slate-400"
          }`}
        />
        <p className="text-sm font-medium text-[#0B2229]">
          {isCompressing
            ? lang === "my"
              ? "ဓာတ်ပုံများကို ချုံ့နေပါသည်..."
              : "Compressing photos..."
            : t.dropTitle}
        </p>
        <p className="text-xs text-slate-500 mt-0.5 mb-2.5">{t.dropSubtitle}</p>
        <button
          type="button"
          disabled={isFull || isCompressing}
          onClick={triggerGalleryPicker}
          className="inline-flex items-center justify-center px-3.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[#0B2229] text-xs font-semibold hover:bg-slate-50 hover:border-slate-300 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shadow-2xs"
        >
          {t.btnBrowseFiles}
        </button>
      </div>

      {warningMsg && (
        <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
          <span>{warningMsg}</span>
        </div>
      )}

      {/* Attached Photo Grid */}
      {photos.length > 0 && (
        <div className="mt-4 grid grid-cols-2 gap-3">
          {photos.map((photo, idx) => (
            <div
              key={photo.id}
              className="border border-slate-200/90 rounded-xl overflow-hidden bg-white shadow-2xs"
            >
              <div className="relative aspect-[4/3] bg-slate-200 group">
                <img
                  src={photo.dataUrl}
                  alt={`Damage photo ${idx + 1}: ${photo.name}`}
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0B2229]/85 via-[#0B2229]/35 to-transparent px-2.5 py-1.5 flex items-center justify-between text-xs text-white">
                  <span className="font-mono-tabular font-semibold">
                    #{idx + 1}
                  </span>
                  <span className="font-mono-tabular text-[11px] text-slate-200">
                    {photo.compressedSizeKB} KB
                  </span>
                </div>
                <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setPreviewPhoto(photo)}
                    aria-label="Inspect photo"
                    className="p-1.5 rounded-lg bg-[#0B2229]/80 text-white hover:bg-[#0B2229] transition-colors cursor-pointer"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removePhoto(photo.id)}
                    aria-label={t.removePhoto}
                    className="p-1.5 rounded-lg bg-red-600/90 text-white hover:bg-red-700 transition-colors cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <div className="p-2 bg-white border-t border-slate-100">
                <input
                  type="text"
                  value={photo.angleNote}
                  onChange={(e) => updateAngleNote(photo.id, e.target.value)}
                  placeholder={t.photoAnglePlaceholder}
                  className="w-full text-xs text-slate-700 placeholder:text-slate-400 bg-transparent focus:outline-none"
                />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Lightbox Modal */}
      {previewPhoto && (
        <div
          className="fixed inset-0 z-50 bg-[#0B2229]/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPreviewPhoto(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-3xl w-full overflow-hidden border border-slate-200 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
              <div className="text-sm font-semibold text-[#0B2229] truncate">
                {previewPhoto.name}{" "}
                <span className="text-xs text-slate-500 font-mono-tabular font-normal">
                  ({previewPhoto.width}×{previewPhoto.height} ·{" "}
                  {previewPhoto.originalSizeKB}KB →{" "}
                  {previewPhoto.compressedSizeKB}KB)
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPreviewPhoto(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#0B2229] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-[#F3F5F7] flex items-center justify-center max-h-[75vh] overflow-auto">
              <img
                src={previewPhoto.dataUrl}
                alt={previewPhoto.name}
                className="max-h-[72vh] w-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
