import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { mailto } from "../data";

/**
 * Shared top navigation.
 * On the homepage the section links are in-page anchors; elsewhere they need
 * to point back at the homepage first.
 *
 * Services opens a panel with the services and the free tools. On phones the
 * same button says Menu, and the panel also carries the other top links. The
 * panel is always in the markup, so search engines see its links.
 */
const SERVICES = [
  { to: "#services", name: "All services" },
  { to: "/saas-accounting", name: "SaaS accounting" },
  { to: "/shopify-accountant", name: "Shopify accounting" },
  { to: "/rd-tax-credits", name: "R&D tax credits" },
  { to: "/frs-102-section-23", name: "FRS 102 changes" },
];
const TOOLS = [
  { to: "/analyst", name: "AI Analyst", desc: "Runway and cash forecast" },
  { to: "/invoices", name: "Invoice checker", desc: "Catch bad bills before you pay" },
  { to: "#ai", name: "AI tax assistant", desc: "Ask a tax question" },
  { to: "/ireland-or-uk", name: "Ireland or UK?", desc: "Where to set up your company" },
];
const MORE = [
  { to: "#pricing", name: "Pricing" },
  { to: "/about", name: "About" },
  { to: "/shop", name: "Shop" },
];

export default function Nav({ home = false }) {
  const [open, setOpen] = useState(false);
  const menu = useRef(null);
  const button = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (e) => {
      if (!menu.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const close = () => setOpen(false);
  const onBlur = (e) => {
    if (e.relatedTarget && !menu.current.contains(e.relatedTarget)) close();
  };
  const link = ({ to, name, desc }, className) => {
    const inner = desc ? <>{name}<small>{desc}</small></> : name;
    return to.startsWith("#") ? (
      <a key={to} href={home ? to : `/${to}`} className={className} onClick={close}>{inner}</a>
    ) : (
      <Link key={to} to={to} className={className} onClick={close}>{inner}</Link>
    );
  };
  const group = (title, items, className = "") => (
    <div className={`nav-group ${className}`}>
      <div className="nav-group-title">{title}</div>
      {items.map((item) => link(item, "nav-item"))}
    </div>
  );

  return (
    <nav className="nav" aria-label="Main">
      <Link to="/" className="logo">
        <img className="logo-mark" src="/merch/head-64.png" alt="" width="40" height="40" />
        FoundrBooks
      </Link>
      <div className="nav-links">
        <div className="nav-menu" ref={menu} onBlur={onBlur}>
          <button
            type="button"
            ref={button}
            className="nav-toggle"
            aria-expanded={open}
            aria-controls="nav-panel"
            onClick={() => setOpen(!open)}
          >
            <span className="nav-wide">Services</span>
            <span className="nav-narrow">Menu</span>
            <svg width="12" height="8" viewBox="0 0 12 8" aria-hidden="true">
              <path d="M1 1.5l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <div className="nav-panel" id="nav-panel" hidden={!open}>
            {group("Services", SERVICES)}
            {group("Free tools", TOOLS)}
            {group("FoundrBooks", MORE, "nav-group-more")}
          </div>
        </div>
        {MORE.map((item) => link(item, item.to === "/shop" ? "nav-link nav-link-shop" : "nav-link"))}
        <a href={mailto()} className="nav-cta">
          <span className="nav-wide">Free 30-min call</span>
          <span className="nav-narrow">Free call</span>
        </a>
      </div>
    </nav>
  );
}
