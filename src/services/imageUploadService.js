import { supabase, isSupabaseConfigured } from '../lib/supabase';

// Configuration Cloudinary (hébergement d'images gratuit, 25 Go/mois, compression WebP/AVIF auto)
const CLOUDINARY_CLOUD_NAME = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME || 'e6bqcivn';
const CLOUDINARY_UPLOAD_PRESET = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET || 'intercars_photos';

// Convertit un Data URL en Blob
export const dataUrlToBlob = (dataUrl) => {
  const arr = dataUrl.split(',');
  const mime = arr[0].match(/:(.*?);/)[1];
  const bstr = atob(arr[1]);
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while (n--) {
    u8arr[n] = bstr.charCodeAt(n);
  }
  return new Blob([u8arr], { type: mime });
};

// Injecte l'optimisation automatique Cloudinary (f_auto,q_auto) dans l'URL finale
const optimizeCloudinaryUrl = (url) => {
  if (!url || !url.includes('/image/upload/')) return url;
  if (url.includes('/image/upload/f_auto')) return url;
  return url.replace('/image/upload/', '/image/upload/f_auto,q_auto/');
};

// Téléverse une image vers Cloudinary (prioritaire) avec fallback Supabase Storage
export const uploadImageToCloudinary = async (dataUrl, vehicleId, index) => {
  if (!dataUrl || !dataUrl.startsWith('data:')) {
    return dataUrl; // Déjà une URL distante (https://...)
  }

  if (CLOUDINARY_CLOUD_NAME && CLOUDINARY_UPLOAD_PRESET) {
    try {
      const formData = new FormData();
      formData.append('file', dataUrl);
      formData.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);
      formData.append('folder', 'inter-cars-import/vehicles');
      if (vehicleId) {
        formData.append('public_id', `${vehicleId}_${Date.now()}_${index}`);
      }

      const response = await fetch(
        `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`,
        {
          method: 'POST',
          body: formData
        }
      );

      if (response.ok) {
        const result = await response.json();
        if (result && result.secure_url) {
          return optimizeCloudinaryUrl(result.secure_url);
        }
      } else {
        const errText = await response.text().catch(() => '');
        console.warn('Cloudinary upload error:', response.status, errText);
      }
    } catch (err) {
      console.warn('Cloudinary upload failed, trying Supabase Storage fallback:', err);
    }
  }

  return uploadImageToSupabase(dataUrl, vehicleId, index);
};

// Téléverse une image vers Supabase Storage (secours si Cloudinary échoue)
export const uploadImageToSupabase = async (dataUrl, vehicleId, index) => {
  if (!dataUrl || !dataUrl.startsWith('data:')) {
    return dataUrl; // Déjà une URL distante (https://...)
  }

  if (!isSupabaseConfigured()) {
    return dataUrl;
  }

  try {
    const blob = dataUrlToBlob(dataUrl);
    const fileExt = blob.type === 'image/png' ? 'png' : 'jpg';
    const fileName = `${vehicleId || 'veh'}_${Date.now()}_${index}.${fileExt}`;
    const filePath = `catalog/${fileName}`;

    const { data, error } = await supabase.storage
      .from('vehicles')
      .upload(filePath, blob, {
        contentType: blob.type,
        upsert: true
      });

    if (!error && data) {
      const { data: publicData } = supabase.storage
        .from('vehicles')
        .getPublicUrl(filePath);

      if (publicData && publicData.publicUrl) {
        return publicData.publicUrl;
      }
    }
  } catch (err) {
    console.warn('Supabase storage upload fallback:', err);
  }

  return dataUrl;
};

// Téléverse une liste complète de photos (vers Cloudinary en priorité)
export const uploadMultipleImages = async (imagesArray, vehicleId) => {
  if (!imagesArray || imagesArray.length === 0) return [];
  const promises = imagesArray.map((img, idx) => uploadImageToCloudinary(img, vehicleId, idx));
  return Promise.all(promises);
};
