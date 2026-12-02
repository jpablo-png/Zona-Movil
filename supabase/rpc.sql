-- Zona-Movil: operaciones transaccionales para el backend Supabase.
-- Ejecutar DESPUÉS de schema.sql desde Supabase > SQL Editor.
-- Solo invocar desde el servidor con SUPABASE_SERVICE_ROLE_KEY. Nunca desde el navegador.

CREATE OR REPLACE FUNCTION public.zm_create_order(
  p_customer_name text,
  p_phone text,
  p_address text,
  p_items jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_customer_id bigint;
  v_order_id bigint;
  v_total bigint := 0;
  v_item record;
  v_product record;
  v_changed integer;
BEGIN
  IF length(trim(coalesce(p_customer_name, ''))) = 0
     OR length(trim(coalesce(p_phone, ''))) = 0
     OR length(trim(coalesce(p_address, ''))) = 0
     OR jsonb_typeof(p_items) <> 'array'
     OR jsonb_array_length(p_items) = 0
     OR jsonb_array_length(p_items) > 50 THEN
    RAISE EXCEPTION 'Datos del pedido inválidos' USING ERRCODE = '22023';
  END IF;

  -- Consolida productos repetidos y procesa IDs en orden estable para reducir bloqueos cruzados.
  FOR v_item IN
    SELECT product_id, SUM(quantity)::integer AS quantity
    FROM jsonb_to_recordset(p_items) AS x(product_id bigint, quantity integer)
    GROUP BY product_id
    ORDER BY product_id
  LOOP
    IF v_item.product_id IS NULL OR v_item.product_id <= 0
       OR v_item.quantity IS NULL OR v_item.quantity < 1 OR v_item.quantity > 100 THEN
      RAISE EXCEPTION 'Producto o cantidad inválidos' USING ERRCODE = '22023';
    END IF;
    SELECT p.id, p.name, p.price, i.stock
      INTO v_product
      FROM products p
      JOIN inventory i ON i.product_id = p.id
     WHERE p.id = v_item.product_id
     FOR UPDATE OF i;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Producto no disponible: %', v_item.product_id USING ERRCODE = 'P0002';
    END IF;
    IF v_product.stock < v_item.quantity THEN
      RAISE EXCEPTION 'Existencias insuficientes para % (disponibles: %)',
        v_product.name, v_product.stock USING ERRCODE = 'P0001';
    END IF;
    v_total := v_total + (v_product.price * v_item.quantity);
    IF v_total > 9000000000000000 THEN
      RAISE EXCEPTION 'Total del pedido fuera de rango' USING ERRCODE = '22003';
    END IF;
  END LOOP;

  INSERT INTO customers(name, phone, address)
  VALUES (trim(p_customer_name), trim(p_phone), trim(p_address))
  ON CONFLICT (phone) DO UPDATE
    SET name = EXCLUDED.name, address = EXCLUDED.address
  RETURNING id INTO v_customer_id;

  INSERT INTO orders(customer_id, status, total_amount)
  VALUES (v_customer_id, 'Pendiente', 0)
  RETURNING id INTO v_order_id;

  FOR v_item IN
    SELECT product_id, SUM(quantity)::integer AS quantity
    FROM jsonb_to_recordset(p_items) AS x(product_id bigint, quantity integer)
    GROUP BY product_id
    ORDER BY product_id
  LOOP
    SELECT p.id, p.name, p.price
      INTO v_product FROM products p WHERE p.id = v_item.product_id;
    INSERT INTO order_items(order_id, product_id, product_name, quantity, unit_price)
    VALUES (v_order_id, v_product.id, v_product.name, v_item.quantity, v_product.price);

    UPDATE inventory
       SET stock = stock - v_item.quantity, updated_at = now()
     WHERE product_id = v_item.product_id AND stock >= v_item.quantity;
    GET DIAGNOSTICS v_changed = ROW_COUNT;
    IF v_changed <> 1 THEN
      RAISE EXCEPTION 'No fue posible reservar existencias para %', v_product.name USING ERRCODE = 'P0001';
    END IF;
  END LOOP;

  INSERT INTO notifications(order_id, type, message)
  VALUES (v_order_id, 'pedido',
          format('Se recibió el pedido #%s de %s.', v_order_id, trim(p_customer_name)));

  RETURN jsonb_build_object('orderId', v_order_id, 'total', v_total);
END;
$$;

CREATE OR REPLACE FUNCTION public.zm_change_order_status(
  p_order_id bigint,
  p_next_status text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order orders%ROWTYPE;
  v_line record;
  v_approved boolean;
BEGIN
  SELECT * INTO v_order FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido no encontrado' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (
    (v_order.status = 'Pendiente' AND p_next_status IN ('Pagado','Cancelado')) OR
    (v_order.status = 'Pagado' AND p_next_status = 'Enviado') OR
    (v_order.status = 'Enviado' AND p_next_status = 'Entregado')
  ) THEN
    RAISE EXCEPTION 'Transición de estado no permitida' USING ERRCODE = '22023';
  END IF;

  IF p_next_status = 'Pagado' THEN
    SELECT EXISTS (
      SELECT 1 FROM payments
       WHERE order_id = p_order_id AND status = 'Aprobado'
    ) INTO v_approved;
    IF NOT v_approved THEN
      RAISE EXCEPTION 'Se requiere un pago aprobado' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF p_next_status = 'Cancelado' THEN
    FOR v_line IN
      SELECT product_id, quantity FROM order_items
       WHERE order_id = p_order_id AND product_id IS NOT NULL
       ORDER BY product_id
    LOOP
      UPDATE inventory
         SET stock = stock + v_line.quantity, updated_at = now()
       WHERE product_id = v_line.product_id;
    END LOOP;
  END IF;

  UPDATE orders SET status = p_next_status WHERE id = p_order_id;
  INSERT INTO notifications(order_id, type, message)
  VALUES (p_order_id, 'estado',
          format('El pedido #%s cambió al estado %s.', p_order_id, p_next_status));

  RETURN jsonb_build_object('success', true, 'status', p_next_status);
END;
$$;

-- Las funciones no se exponen a usuarios anónimos ni autenticados.
REVOKE ALL ON FUNCTION public.zm_create_order(text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.zm_change_order_status(bigint, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.zm_create_order(text, text, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.zm_change_order_status(bigint, text) TO service_role;
