-- O lembrete padrão dizia "hoje", o que ficava errado com antecedência de 12 h ou mais.
-- Só troca quem ainda usa o texto padrão; textos editados pelo dono não mudam.
UPDATE "manual_templates" SET "body" = 'Oi, {{cliente}}! Lembrete: {{servico}} do {{veiculo}} em {{data}} às {{hora}} no {{lava_jato}}. Até já!', "updated_at" = now()
WHERE "event" = 'reminder' AND "body" = 'Oi, {{cliente}}! Lembrete: {{servico}} do {{veiculo}} hoje às {{hora}} no {{lava_jato}}. Até já!';
