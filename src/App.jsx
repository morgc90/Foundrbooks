import { Routes, Route } from "react-router-dom";
import Seo from "./components/Seo";
import WhatsAppButton from "./components/WhatsAppButton";
import Home from "./pages/Home";
import About from "./pages/About";
import SaasAccounting from "./pages/SaasAccounting";
import RdTaxCredits from "./pages/RdTaxCredits";
import VatDigitalServices from "./pages/VatDigitalServices";
import IrelandVsUk from "./pages/IrelandVsUk";
import IrelandOrUk from "./pages/IrelandOrUk";
import Frs102Section23 from "./pages/Frs102Section23";
import Shop from "./pages/Shop";
import Analyst from "./pages/Analyst";
import Invoices from "./pages/Invoices";
import Article from "./pages/Article";
import { ARTICLE_PATHS } from "./articles";
import Success from "./pages/Success";
import NotFound from "./pages/NotFound";
import "./App.css";
import "./theme.css";

export default function App() {
  return (
    <>
      <Seo />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/about" element={<About />} />
        <Route path="/saas-accounting" element={<SaasAccounting />} />
        <Route path="/rd-tax-credits" element={<RdTaxCredits />} />
        <Route path="/vat-digital-services" element={<VatDigitalServices />} />
        <Route path="/ireland-vs-uk-company" element={<IrelandVsUk />} />
        <Route path="/ireland-or-uk" element={<IrelandOrUk />} />
        <Route path="/frs-102-section-23" element={<Frs102Section23 />} />
        {ARTICLE_PATHS.map((p) => (
          <Route key={p} path={p} element={<Article path={p} />} />
        ))}
        <Route path="/shop" element={<Shop />} />
        <Route path="/analyst" element={<Analyst />} />
        <Route path="/invoices" element={<Invoices />} />
        <Route path="/success" element={<Success />} />
        <Route path="/404" element={<NotFound />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      <WhatsAppButton />
    </>
  );
}
