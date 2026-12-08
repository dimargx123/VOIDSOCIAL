-- VOID profile appearance fields and shared profile media bucket.
-- Safe to run once; uses IF NOT EXISTS / upsert behavior.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS profile_emoji text,
  ADD COLUMN IF NOT EXISTS profile_theme text NOT NULL DEFAULT 'violet',
  ADD COLUMN IF NOT EXISTS profile_background_url text,
  ADD COLUMN IF NOT EXISTS profile_accent text;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'void-profile-media',
  'void-profile-media',
  true,
  10485760,
  ARRAY['image/png', 'image/jpeg', 'image/gif', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "VOID profile media upload own folder" ON storage.objects;
CREATE POLICY "VOID profile media upload own folder"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'void-profile-media'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

DROP POLICY IF EXISTS "VOID profile media update own folder" ON storage.objects;
CREATE POLICY "VOID profile media update own folder"
ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id = 'void-profile-media'
  AND (storage.foldername(name))[1] = auth.uid()::text
)
WITH CHECK (
  bucket_id = 'void-profile-media'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

DROP POLICY IF EXISTS "VOID profile media delete own folder" ON storage.objects;
CREATE POLICY "VOID profile media delete own folder"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'void-profile-media'
  AND (storage.foldername(name))[1] = auth.uid()::text
);


-- Allow each signed-in user to update only their own profile row.
DROP POLICY IF EXISTS "VOID users update own profile" ON public.profiles;
CREATE POLICY "VOID users update own profile"
ON public.profiles FOR UPDATE TO authenticated
USING (auth.uid() = id)
WITH CHECK (auth.uid() = id);
