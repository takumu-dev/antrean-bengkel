INSERT INTO job (id, plate, status) VALUES (1, 'B1234XYZ', 'waiting') ON CONFLICT (id) DO NOTHING;
