/*
# Create avatars storage bucket

1. Storage
- Create a public bucket named `avatars` for user profile photos.
- Set a 2MB file size limit.
- Allow only image MIME types (image/jpeg, image/png, image/webp, image/gif).

2. Security (Storage RLS policies)
- SELECT (read): public — anyone can view avatars (TO anon, authenticated, USING true).
- INSERT: authenticated users can upload only to a folder matching their own user ID path (`auth.uid()/'filename'`).
- UPDATE: authenticated users can replace only their own avatar.
- DELETE: authenticated users can delete only their own avatar.

3. Important notes
- Avatars are stored at path `auth.uid()/filename` so each user's files are isolated.
- The bucket is public so avatar URLs work in <img> tags without signed URLs.
- The profiles table already has an `avatar_url` text column for storing the public URL.
*/

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'avatars',
  'avatars',
  true,
  2097152,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO NOTHING;

-- Read: anyone can view avatars
DROP POLICY IF EXISTS "avatar_public_read" ON storage.objects;
CREATE POLICY "avatar_public_read" ON storage.objects
  FOR SELECT TO anon, authenticated
  USING (bucket_id = 'avatars');

-- Insert: authenticated users can upload to their own folder
DROP POLICY IF EXISTS "avatar_insert_own" ON storage.objects;
CREATE POLICY "avatar_insert_own" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- Update: authenticated users can replace only their own
DROP POLICY IF EXISTS "avatar_update_own" ON storage.objects;
CREATE POLICY "avatar_update_own" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- Delete: authenticated users can delete only their own
DROP POLICY IF EXISTS "avatar_delete_own" ON storage.objects;
CREATE POLICY "avatar_delete_own" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
