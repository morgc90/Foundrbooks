import { Link } from "react-router-dom";
import { A2X, CONTACT, CREDENTIAL, GOOGLE_PROFILE, GUIDES, XERO, whatsappLink } from "../data";
import Badges from "./Badges";

export default function Footer() {
  return (
    <footer className="footer">
      <div className="footer-inner">
        <div>
          <div className="logo">
            <img className="logo-mark" src="/merch/head-64.png" alt="" width="40" height="40" />
            FoundrBooks
          </div>
          <p className="footer-desc">
            Specialist accounting for founders, freelancers and the self-employed across the UK
            and Ireland.
          </p>
          <a
            className="footer-credential"
            href={CREDENTIAL.directoryUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            {CREDENTIAL.name} · listed with {CREDENTIAL.body} ↗
          </a>
          <div className="footer-credential footer-credential-plain">
            {XERO.partnerLabel} · {XERO.long} · {A2X.short}
          </div>
          <Badges className="badge-row-footer" />
        </div>
        <div className="footer-links">
          <div className="footer-col">
            <div className="footer-col-title">Guides</div>
            {GUIDES.map((g) => (
              <Link key={g.to} to={g.to}>{g.name}</Link>
            ))}
          </div>
          <div className="footer-col">
            <div className="footer-col-title">Services</div>
            <Link to="/about">About</Link>
            <Link to="/ireland-or-uk">Ireland or UK? (tool)</Link>
            <a href="/#services">Startup accounting</a>
            <a href="/#pricing">Pricing</a>
            <a href="/#ai">AI tax assistant</a>
            <Link to="/analyst">AI Analyst</Link>
            <Link to="/invoices">Invoice checker</Link>
            <Link to="/shop">Merch shop</Link>
          </div>
          <div className="footer-col">
            <div className="footer-col-title">Contact</div>
            <a href={whatsappLink()} target="_blank" rel="noopener noreferrer">
              Chat on WhatsApp
            </a>
            <a href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a>
            <a href={GOOGLE_PROFILE.url} target="_blank" rel="noopener noreferrer">
              {GOOGLE_PROFILE.label} ↗
            </a>
            <Link to="/">foundrbooks.com</Link>
          </div>
        </div>
      </div>
      <div className="footer-bottom">
        <span>© 2026 FoundrBooks. All rights reserved.</span>
        <span>Chartered accountant · UK &amp; Ireland · Payments by Stripe</span>
      </div>
    </footer>
  );
}
