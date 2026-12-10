-- Ferme df_make_sale (9 arguments) au navigateur : 20261211_price_up.sql avait supprimé l'ancienne version (qui avait son « revoke ») et créé la nouvelle sans.
-- Les tables étaient déjà fermées au public, donc rien n'était ouvert en pratique ; ici la fonction est fermée elle aussi, comme les autres.
-- Retour en arrière : aucun besoin (seul le serveur, clé de service, appelle cette fonction).
revoke all on function public.df_make_sale(text, text, jsonb, numeric, text, boolean, numeric, numeric, numeric) from public, anon, authenticated;
