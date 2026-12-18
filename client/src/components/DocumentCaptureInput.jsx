import React, { useRef, useState } from 'react';
import { Camera, Image as ImageIcon, RefreshCw, Trash2 } from 'lucide-react';

/**
 * Compresses an image File client-side using <canvas> to max 1024px width
 * at 0.80 JPEG quality (~80–110 KB) so text on physical IDs stays crisp.
 * @param {File} file
 * @returns {Promise<string>} Base64 JPEG data URL
 */
function compressImageFile(file) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      try {
        const maxWidth = 1024;
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;

        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
        URL.revokeObjectURL(objectUrl);
        resolve(dataUrl);
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not read selected image file.'));
    };

    img.src = objectUrl;
  });
}

function estimateBase64KB(dataUrl) {
  if (!dataUrl) return 0;
  const base64Part = dataUrl.split(',')[1] || '';
  return Math.round((base64Part.length * 3) / 4 / 1024);
}

/**
 * Reusable direct-camera & gallery image capture component with client-side JPEG compression.
 * @param {object} props
 * @param {string} props.label
 * @param {string} props.value
 * @param {Function} props.onChange
 * @param {'user'|'environment'} [props.captureMode='environment']
 * @param {string} [props.helperText]
 */
export function DocumentCaptureInput({
  label,
  value,
  onChange,
  captureMode = 'environment',
  helperText = ''
}) {
  const cameraInputRef = useRef(null);
  const galleryInputRef = useRef(null);
  const [compressing, setCompressing] = useState(false);
  const [error, setError] = useState('');

  const handleFileSelected = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setError('');
    setCompressing(true);
    try {
      const compressed = await compressImageFile(file);
      onChange(compressed);
    } catch (err) {
      setError(err.message || 'Image compression failed.');
    } finally {
      setCompressing(false);
    }
  };

  const sizeKb = estimateBase64KB(value);

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-2.5">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-slate-800">{label}</span>
        {value && (
          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
            ~{sizeKb} KB
          </span>
        )}
      </div>

      {helperText && !value && (
        <p className="mb-2 text-[11px] text-slate-500">{helperText}</p>
      )}

      {value ? (
        <div className="space-y-2">
          <div className="relative overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
            <img
              src={value}
              alt={label}
              className="max-h-40 w-full object-contain"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              className="pg-btn-secondary flex-1 py-1.5 text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Retake
            </button>
            <button
              type="button"
              onClick={() => onChange('')}
              className="pg-btn-secondary border-rose-200 text-rose-600 py-1.5 text-xs"
            >
              <Trash2 className="h-3.5 w-3.5" /> Remove
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={compressing}
            onClick={() => cameraInputRef.current?.click()}
            className="pg-btn-secondary border-teal-200 bg-teal-50/70 text-teal-800 py-2 text-xs"
          >
            <Camera className="h-4 w-4" />
            <span>{compressing ? 'Compressing...' : 'Snap Photo'}</span>
          </button>
          <button
            type="button"
            disabled={compressing}
            onClick={() => galleryInputRef.current?.click()}
            className="pg-btn-secondary py-2 text-xs"
          >
            <ImageIcon className="h-4 w-4 text-slate-600" />
            <span>Gallery</span>
          </button>
        </div>
      )}

      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture={captureMode}
        onChange={handleFileSelected}
        className="hidden"
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileSelected}
        className="hidden"
      />

      {error && (
        <p className="mt-1.5 text-[11px] font-semibold text-rose-600">{error}</p>
      )}
    </div>
  );
}