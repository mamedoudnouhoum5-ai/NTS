-- Champ de commentaire éditorial facultatif affiché sur la fiche publique du service.
-- Migration additive et idempotente, compatible avec un catalogue déjà créé.
alter table public.service_catalog
  add column if not exists comment text not null default '';
