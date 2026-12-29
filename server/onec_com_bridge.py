"""
Read-only V83.COMConnector bridge for Discover Invest 1C:ERP USO 2.4 (USO24).
Never prints or logs ONEC_PASSWORD or other credentials.
"""

import argparse
import json
import os
import sys
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

ROOT_DIR = Path(__file__).resolve().parent.parent
load_dotenv(ROOT_DIR / ".env", encoding="utf-8")


def _build_conn_str() -> str:
    base = (os.getenv("ONEC_CONNECT_STRING") or 'Srvr="HW-1";Ref="USO24";').strip()
    if not base.endswith(";"):
        base += ";"
    user = (os.getenv("ONEC_USER") or "").strip()
    password = os.getenv("ONEC_PASSWORD") or ""
    if not user or not password:
        raise RuntimeError(
            "ONEC_USER and ONEC_PASSWORD must be set in .env (never commit or print them)."
        )
    return f'{base}Usr="{user}";Pwd="{password}";'


def _connect():
    try:
        import pythoncom  # type: ignore
        import win32com.client  # type: ignore
    except ImportError as exc:
        raise RuntimeError(f"pywin32 is missing in .venv: {exc}") from exc

    pythoncom.CoInitialize()
    conn_str = _build_conn_str()
    try:
        connector = win32com.client.Dispatch("V83.COMConnector")
        return connector.Connect(conn_str)
    except Exception as exc:
        msg = str(exc)
        if "-2147319779" in msg:
            raise RuntimeError(
                'COM class V83.COMConnector not registered (-2147319779). Run as Admin: '
                'regsvr32 "C:\\Program Files\\1cv8\\8.3.27.1688\\bin\\comcntr.dll"'
            ) from exc
        raise RuntimeError(f"1C COM connection failed: {msg}") from exc


def _query_rows(conn: Any, query_text: str, params: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    q = conn.NewObject("Запрос")
    q.Text = query_text
    if params:
        for k, v in params.items():
            q.SetParameter(k, v)
    res = q.Execute()
    sel = res.Choose()
    cols = [res.Columns.Get(i).Name for i in range(res.Columns.Count())]
    rows: list[dict[str, Any]] = []
    while sel.Next():
        row: dict[str, Any] = {}
        for col in cols:
            val = getattr(sel, col)
            if isinstance(val, (str, int, float, bool)) or val is None:
                row[col] = val
            else:
                row[col] = str(val)
        rows.append(row)
    return rows


def cmd_health() -> dict[str, Any]:
    conn = _connect()
    rows = _query_rows(
        conn,
        """
        ВЫБРАТЬ ПЕРВЫЕ 3
            Т.Наименование КАК Организация,
            Т.ИНН КАК ИНН
        ИЗ
            Справочник.Организации КАК Т
        ГДЕ
            НЕ Т.ПометкаУдаления
        """,
    )
    return {
        "ok": True,
        "mode": "read-only",
        "infobase": os.getenv("ONEC_CONNECT_STRING") or 'Srvr="HW-1";Ref="USO24";',
        "organizations": rows,
    }


def cmd_warehouses() -> dict[str, Any]:
    conn = _connect()
    rows = _query_rows(
        conn,
        """
        ВЫБРАТЬ ПЕРВЫЕ 50
            Т.Наименование КАК Склад,
            ПРЕДСТАВЛЕНИЕ(Т.ТипСклада) КАК ТипСклада
        ИЗ
            Справочник.Склады КАК Т
        ГДЕ
            НЕ Т.ПометкаУдаления
        УПОРЯДОЧИТЬ ПО
            Т.Наименование
        """,
    )
    return {"ok": True, "count": len(rows), "warehouses": rows}


def cmd_counterparties(search: str = "", limit: int = 25) -> dict[str, Any]:
    conn = _connect()
    rows = _query_rows(
        conn,
        f"""
        ВЫБРАТЬ ПЕРВЫЕ {int(limit)}
            Т.Наименование КАК Наименование,
            Т.ИНН КАК ИНН,
            Т.РегистрационныйНомер КАК РегНомер,
            ПРЕДСТАВЛЕНИЕ(Т.ЮридическоеФизическоеЛицо) КАК ТипЛица
        ИЗ
            Справочник.Контрагенты КАК Т
        ГДЕ
            НЕ Т.ПометкаУдаления
            И (&Search = "" ИЛИ Т.Наименование ПОДОБНО &LikeSearch ИЛИ Т.ИНН = &Search ИЛИ Т.РегистрационныйНомер = &Search)
        УПОРЯДОЧИТЬ ПО
            Т.Наименование
        """,
        {"Search": search, "LikeSearch": f"%{search}%"},
    )
    return {"ok": True, "count": len(rows), "counterparties": rows}


def cmd_stock_summary(warehouse_name: str = "Центральный распределительный склад1") -> dict[str, Any]:
    conn = _connect()
    rows = _query_rows(
        conn,
        """
        ВЫБРАТЬ ПЕРВЫЕ 100
            ПРЕДСТАВЛЕНИЕ(Т.Номенклатура) КАК Номенклатура,
            Т.Номенклатура.Код КАК Код,
            ПРЕДСТАВЛЕНИЕ(Т.Склад) КАК Склад,
            Т.ВНаличииКонечныйОстаток КАК Остаток,
            Т.ВНаличииПриход КАК Приход,
            Т.ВНаличииРасход КАК Расход
        ИЗ
            РегистрНакопления.ТоварыНаСкладах.ОстаткиИОбороты КАК Т
        ГДЕ
            Т.Склад.Наименование = &WarehouseName
            И (Т.ВНаличииКонечныйОстаток <> 0 ИЛИ Т.ВНаличииПриход <> 0 ИЛИ Т.ВНаличииРасход <> 0)
        УПОРЯДОЧИТЬ ПО
            Т.ВНаличииКонечныйОстаток УБЫВ
        """,
        {"WarehouseName": warehouse_name},
    )
    return {"ok": True, "warehouse": warehouse_name, "count": len(rows), "rows": rows}


def cmd_pull_snapshot(warehouse_name: str = "Центральный распределительный склад1") -> dict[str, Any]:
    conn = _connect()
    orgs = _query_rows(
        conn,
        """
        ВЫБРАТЬ ПЕРВЫЕ 20
            Т.Наименование КАК Организация,
            Т.ИНН КАК ИНН
        ИЗ
            Справочник.Организации КАК Т
        ГДЕ
            НЕ Т.ПометкаУдаления
        """,
    )
    warehouses = _query_rows(
        conn,
        """
        ВЫБРАТЬ
            Т.Наименование КАК Склад,
            ПРЕДСТАВЛЕНИЕ(Т.ТипСклада) КАК ТипСклада
        ИЗ
            Справочник.Склады КАК Т
        ГДЕ
            НЕ Т.ПометкаУдаления
        УПОРЯДОЧИТЬ ПО
            Т.Наименование
        """,
    )
    stock = _query_rows(
        conn,
        """
        ВЫБРАТЬ ПЕРВЫЕ 250
            ПРЕДСТАВЛЕНИЕ(Т.Номенклатура) КАК Номенклатура,
            Т.Номенклатура.Код КАК Код,
            ПРЕДСТАВЛЕНИЕ(Т.Номенклатура.ЕдиницаИзмерения) КАК ЕдИзм,
            ПРЕДСТАВЛЕНИЕ(Т.Склад) КАК Склад,
            Т.ВНаличииКонечныйОстаток КАК Остаток,
            Т.ВНаличииПриход КАК Приход,
            Т.ВНаличииРасход КАК Расход
        ИЗ
            РегистрНакопления.ТоварыНаСкладах.ОстаткиИОбороты КАК Т
        ГДЕ
            Т.Склад.Наименование = &WarehouseName
            И (Т.ВНаличииКонечныйОстаток <> 0 ИЛИ Т.ВНаличииПриход <> 0 ИЛИ Т.ВНаличииРасход <> 0)
        УПОРЯДОЧИТЬ ПО
            Т.ВНаличииКонечныйОстаток УБЫВ
        """,
        {"WarehouseName": warehouse_name},
    )
    counterparties = _query_rows(
        conn,
        """
        ВЫБРАТЬ ПЕРВЫЕ 150
            Т.Наименование КАК Наименование,
            Т.ИНН КАК ИНН,
            Т.РегистрационныйНомер КАК РегНомер,
            ПРЕДСТАВЛЕНИЕ(Т.ЮридическоеФизическоеЛицо) КАК ТипЛица
        ИЗ
            Справочник.Контрагенты КАК Т
        ГДЕ
            НЕ Т.ПометкаУдаления
        УПОРЯДОЧИТЬ ПО
            Т.Наименование
        """,
    )
    construction_objects = _query_rows(
        conn,
        """
        ВЫБРАТЬ
            Т.Наименование КАК Наименование,
            Т.ЭтоГруппа КАК ЭтоГруппа,
            ПРЕДСТАВЛЕНИЕ(Т.Родитель) КАК Группа
        ИЗ
            Справочник.НаправленияДеятельности КАК Т
        ГДЕ
            НЕ Т.ПометкаУдаления
            И НЕ Т.ЭтоГруппа
        УПОРЯДОЧИТЬ ПО
            Т.Наименование
        """,
    )
    material_transfers = _query_rows(
        conn,
        """
        ВЫБРАТЬ ПЕРВЫЕ 100
            Т.Дата КАК Дата,
            Т.Номер КАК Номер,
            ПРЕДСТАВЛЕНИЕ(Т.СкладОтправитель) КАК Откуда,
            ПРЕДСТАВЛЕНИЕ(Т.СкладПолучатель) КАК Куда,
            ПРЕДСТАВЛЕНИЕ(Т.Ответственный) КАК Ответственный
        ИЗ
            Документ.ПеремещениеТоваров КАК Т
        ГДЕ
            НЕ Т.ПометкаУдаления
            И Т.Проведен
        УПОРЯДОЧИТЬ ПО
            Т.Дата УБЫВ
        """,
    )
    transfer_items_rows = _query_rows(
        conn,
        """
        ВЫБРАТЬ ПЕРВЫЕ 800
            Т.Ссылка.Номер КАК Номер,
            Т.Номенклатура.Код КАК Код,
            ПРЕДСТАВЛЕНИЕ(Т.Номенклатура) КАК Номенклатура,
            ПРЕДСТАВЛЕНИЕ(Т.Номенклатура.ЕдиницаИзмерения) КАК ЕдИзм,
            Т.Количество КАК Колво
        ИЗ
            Документ.ПеремещениеТоваров.Товары КАК Т
        ГДЕ
            НЕ Т.Ссылка.ПометкаУдаления
            И Т.Ссылка.Проведен
        УПОРЯДОЧИТЬ ПО
            Т.Ссылка.Дата УБЫВ
        """,
    )
    items_by_doc: dict[str, list[dict[str, Any]]] = {}
    for item in transfer_items_rows:
        doc_no = str(item.get("Номер") or "")
        if not doc_no:
            continue
        items_by_doc.setdefault(doc_no, []).append({
            "Код": item.get("Код") or "",
            "Номенклатура": str(item.get("Номенклатура") or "").strip(),
            "ЕдИзм": item.get("ЕдИзм") or "",
            "Колво": item.get("Колво") or 0,
        })
    for tr in material_transfers:
        tr["items"] = items_by_doc.get(str(tr.get("Номер") or ""), [])
    ks2_realizations = _query_rows(
        conn,
        """
        ВЫБРАТЬ ПЕРВЫЕ 50
            Т.Дата КАК Дата,
            Т.Номер КАК Номер,
            Т.СуммаДокумента КАК Сумма,
            ПРЕДСТАВЛЕНИЕ(Т.Контрагент) КАК Контрагент,
            ПРЕДСТАВЛЕНИЕ(Т.Организация) КАК Организация
        ИЗ
            Документ.РеализацияТоваровУслуг КАК Т
        ГДЕ
            НЕ Т.ПометкаУдаления
            И Т.Проведен
        УПОРЯДОЧИТЬ ПО
            Т.Дата УБЫВ
        """,
    )
    rbp_97_balances = _query_rows(
        conn,
        """
        ВЫБРАТЬ ПЕРВЫЕ 50
            Т.Счет.Код КАК КодСчета,
            Т.Счет.Наименование КАК НаименованиеСчета,
            ПРЕДСТАВЛЕНИЕ(Т.Организация) КАК Организация,
            Т.СуммаОстатокДт КАК ОстатокДт
        ИЗ
            РегистрБухгалтерии.Хозрасчетный.Остатки(, Счет.Код ПОДОБНО "97%") КАК Т
        ГДЕ
            Т.СуммаОстатокДт <> 0
        УПОРЯДОЧИТЬ ПО
            Т.СуммаОстатокДт УБЫВ
        """,
    )

    snapshot = {
        "ok": True,
        "source": "USO24",
        "warehouse": warehouse_name,
        "counts": {
            "organizations": len(orgs),
            "warehouses": len(warehouses),
            "stock_items": len(stock),
            "counterparties": len(counterparties),
            "construction_objects": len(construction_objects),
            "material_transfers": len(material_transfers),
            "ks2_realizations": len(ks2_realizations),
            "rbp_97_balances": len(rbp_97_balances),
        },
        "organizations": orgs,
        "warehouses": warehouses,
        "stock": stock,
        "counterparties": counterparties,
        "construction_objects": construction_objects,
        "material_transfers": material_transfers,
        "ks2_realizations": ks2_realizations,
        "rbp_97_balances": rbp_97_balances,
    }
    out_path = ROOT_DIR / "data" / "uso24_snapshot.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2), encoding="utf-8")
    return {"ok": True, "saved_to": str(out_path), "counts": snapshot["counts"]}


def main() -> int:
    parser = argparse.ArgumentParser(description="Read-only 1C USO24 COM bridge")
    parser.add_argument("action", choices=["health", "warehouses", "counterparties", "stock", "pull"])
    parser.add_argument("--search", default="")
    parser.add_argument("--warehouse", default="Центральный распределительный склад1")
    args = parser.parse_args()

    try:
        if args.action == "health":
            out = cmd_health()
        elif args.action == "warehouses":
            out = cmd_warehouses()
        elif args.action == "counterparties":
            out = cmd_counterparties(search=args.search)
        elif args.action == "stock":
            out = cmd_stock_summary(warehouse_name=args.warehouse)
        else:
            out = cmd_pull_snapshot(warehouse_name=args.warehouse)
        print(json.dumps(out, ensure_ascii=False))
        return 0
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False))
        return 1


if __name__ == "__main__":
    sys.exit(main())
