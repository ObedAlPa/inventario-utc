-- Ejecutar una vez en Supabase > SQL Editor para habilitar las fotos de bienes.
-- El bucket es publico para que las imagenes puedan verse desde la PWA.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('bienes-fotos', 'bienes-fotos', TRUE, 5242880, ARRAY['image/jpeg'])
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "bienes-fotos lectura" ON storage.objects;
CREATE POLICY "bienes-fotos lectura" ON storage.objects
FOR SELECT TO anon, authenticated
USING (bucket_id = 'bienes-fotos');

DROP POLICY IF EXISTS "bienes-fotos carga" ON storage.objects;
CREATE POLICY "bienes-fotos carga" ON storage.objects
FOR INSERT TO anon, authenticated
WITH CHECK (bucket_id = 'bienes-fotos');

DROP POLICY IF EXISTS "bienes-fotos reemplazo" ON storage.objects;
CREATE POLICY "bienes-fotos reemplazo" ON storage.objects
FOR UPDATE TO anon, authenticated
USING (bucket_id = 'bienes-fotos')
WITH CHECK (bucket_id = 'bienes-fotos');
