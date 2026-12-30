import React, { useEffect, useId, useMemo, useState } from "react";
import { Check, Copy, Download, Search } from "lucide-react";
import { parseEnglishAmount, parseReal, useLocale } from "./locale.js";
import { External, Note, Select, SourceList } from "./common.jsx";
import {
  digits,
  enoughBuyers,
  place,
  range,
  read,
  recordLink,
  regions,
  rowsLink,
  search,
  thin,
  unitName,
} from "./medicine-prices.js";
import study from "../data/medicine-reference.json" with { type: "json" };

const file = "/medicine-prices.json";
const example = "268856-comprimido"; // losartan 50 mg, one of the most bought
const repository = "https://github.com/Tokens4Humanity/taxdaq/blob/main/";

// A round quantity to start from.
const typical = (medicine) => Number(medicine.usual.toPrecision(1));

function useText() {
  const locale = useLocale();
  const { pt, num, money } = locale;
  return {
    ...locale,
    t: (en, br) => (pt ? br : en),
    percent: (share, d = 0) => num(100 * share, d) + "%",
    price: (value) => money(value, "BRL", digits(value)),
    parse: (text) => (pt ? parseReal : parseEnglishAmount)(text.trim()),
  };
}

export function MedicinePrices() {
  const { t } = useText();
  return (
    <div className="med">
      <h1>
        {t(
          "What should this medicine cost?",
          "Quanto deve custar este remédio?",
        )}
      </h1>
      <Answer />
      <Tool />
      <Uses />
      <Trust />
      <Method />
    </div>
  );
}

function Tool() {
  const { t, pt, num, lang } = useText();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [id, setId] = useState(example);
  const [amount, setAmount] = useState("");
  const [region, setRegion] = useState("any");
  const [paid, setPaid] = useState("");

  function load() {
    setFailed(false);
    fetch(file)
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((raw) => {
        const list = read(raw);
        const query = new URLSearchParams(location.search);
        const asked = list.find((m) => m.id === query.get("medicine"));
        const first = asked ?? list.find((m) => m.id === example) ?? list[0];
        const quantity = Number(query.get("quantity"));
        setData({ ...raw, list });
        setId(first.id);
        setAmount(num(quantity > 0 ? quantity : typical(first)));
        if (Object.hasOwn(regions, query.get("region")))
          setRegion(query.get("region"));
      })
      .catch(() => setFailed(true));
  }
  useEffect(load, []);
  // Thousands separators differ between the languages.
  const { parse } = useText();
  const [written, setWritten] = useState(lang);
  if (written !== lang) {
    const old = pt ? parseEnglishAmount : parseReal;
    setWritten(lang);
    setAmount(old(amount) > 0 ? num(old(amount)) : "");
    setPaid("");
  }

  const medicine = data?.list.find((m) => m.id === id);
  const quantity = parse(amount);
  useEffect(() => {
    if (!medicine || !(quantity > 0)) return;
    const query = new URLSearchParams(location.search);
    query.set("medicine", id);
    query.set("quantity", quantity);
    if (region === "any") query.delete("region");
    else query.set("region", region);
    history.replaceState(null, "", "?" + query + location.hash);
  }, [medicine, quantity, region]);

  return (
    <section className="med-tool" aria-label={t("Price finder", "Consulta")}>
      <div className="panel med-ask">
        <Finder
          list={data?.list}
          medicine={medicine}
          choose={(m) => {
            setId(m.id);
            setAmount(num(typical(m)));
            setPaid("");
          }}
        />
        <label>
          {medicine
            ? t(
                `Quantity (unit: ${unitName(medicine.unit, false)})`,
                `Quantidade (unidade: ${unitName(medicine.unit, true)})`,
              )
            : t("Quantity", "Quantidade")}
          <input
            inputMode="numeric"
            autoComplete="off"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
        <Select
          label={t("Region of the buyer", "Região de quem compra")}
          value={region}
          set={setRegion}
          options={{
            any: t("All of Brazil", "Brasil todo"),
            ...Object.fromEntries(
              Object.entries(regions).map(([k, v]) => [k, v[pt ? 1 : 0]]),
            ),
          }}
        />
        <label className="med-paid">
          {t(
            "Price you want to check, per unit (optional)",
            "Preço que você quer conferir, por unidade (opcional)",
          )}
          <input
            inputMode="decimal"
            autoComplete="off"
            placeholder="R$"
            value={paid}
            onChange={(e) => setPaid(e.target.value)}
          />
        </label>
      </div>
      <div className="panel med-result" aria-live="polite">
        {failed ? (
          <p>
            {t("The prices did not load. ", "Os preços não carregaram. ")}
            <button className="cta" onClick={load}>
              {t("Try again", "Tentar de novo")}
            </button>
          </p>
        ) : !medicine ? (
          <p>{t("Loading prices…", "Carregando os preços…")}</p>
        ) : !(quantity > 0) ? (
          <p>{t("Type a quantity.", "Digite uma quantidade.")}</p>
        ) : (
          <Result
            {...{ data, medicine, quantity, region }}
            paid={parse(paid.replace("R$", ""))}
          />
        )}
      </div>
    </section>
  );
}

function Finder({ list, medicine, choose }) {
  const { t, pt, num } = useText();
  const id = useId();
  const [text, setText] = useState("");
  const found = useMemo(
    () => (list && text ? search(list, text) : []),
    [list, text],
  );
  return (
    <div className="med-finder">
      <label htmlFor={id}>{t("Medicine", "Remédio")}</label>
      <div className="search">
        <Search size={18} />
        <input
          id={id}
          type="search"
          autoComplete="off"
          placeholder={t("Amoxicillin 500", "Amoxicilina 500")}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && found.length) {
              choose(found[0]);
              setText("");
            }
          }}
        />
      </div>
      {text ? (
        <ul className="med-found">
          {found.map((m) => (
            <li key={m.id}>
              <button
                onClick={() => {
                  choose(m);
                  setText("");
                }}
              >
                <span lang="pt-BR">{m.name}</span>
                <small>
                  {unitName(m.unit, pt)} · {num(m.buyers)}{" "}
                  {t("buyers", "compradores")}
                </small>
              </button>
            </li>
          ))}
          {list && !found.length && (
            <li className="med-none">
              {t(
                "Not found. Try only the first word, in Portuguese. If fewer than 5 public buyers bought it in 12 months, we give no range.",
                "Não encontramos. Tente só a primeira palavra. Se menos de 5 compradores públicos compraram em 12 meses, não mostramos faixa.",
              )}
            </li>
          )}
        </ul>
      ) : (
        medicine && (
          <p className="med-chosen">
            <b lang="pt-BR">{medicine.name}</b>
            <small>
              {unitName(medicine.unit, pt)} · CATMAT {medicine.code}
            </small>
          </p>
        )
      )}
    </div>
  );
}

function Result({ data, medicine, quantity, region, paid }) {
  const { t, pt, num, price, date, money } = useText();
  const [copied, setCopied] = useState(false);
  const fair = range(medicine, quantity, data.regions[region] ?? 0);
  const unit = unitName(medicine.unit, pt);
  const { ceiling } = medicine;
  const where = place(paid, fair, ceiling);
  const summary = [
    `${medicine.name} (CATMAT ${medicine.code}), ${unit}.`,
    t(
      `For ${num(quantity)} units, the middle price is ${price(fair.middle)}. Half of the prices are between ${price(fair.low)} and ${price(fair.high)}.`,
      `Para ${num(quantity)} unidades, o preço mediano é ${price(fair.middle)}. Metade dos preços fica entre ${price(fair.low)} e ${price(fair.high)}.`,
    ),
    t(
      `Based on ${num(medicine.purchases)} public purchases by ${num(medicine.buyers)} buyers, from ${date(data.from)} to ${date(data.to)}. The latest is from ${date(medicine.latest)}.`,
      `Base: ${num(medicine.purchases)} compras públicas de ${num(medicine.buyers)} compradores, de ${date(data.from)} a ${date(data.to)}. A mais recente é de ${date(medicine.latest)}.`,
    ),
    t(
      "The price is adjusted for quantity and region. Sources: Compras.gov.br and Banco de Preços em Saúde. Check the original records before you use it.",
      "Preço ajustado por quantidade e região. Fontes: Compras.gov.br e Banco de Preços em Saúde. Confira os registros originais antes de usar.",
    ),
  ].join(" ");
  async function copy() {
    await navigator.clipboard.writeText(summary + " " + location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  }
  const verdict = {
    unit: t(
      "This is more than ten times away from the middle price. First check the unit: it may be the price of a box.",
      "Está mais de dez vezes longe do preço mediano. Primeiro confira a unidade: pode ser o preço da caixa.",
    ),
    ceiling: t(
      "This is above the highest legal ceiling we found. Check the ceiling of the exact product in the CMED list.",
      "Está acima do maior teto legal que encontramos. Confira na lista da CMED o teto do produto exato.",
    ),
    above: t(
      "This is above the range. There can be good reasons: urgency, a far town, a shortage. The purchase file should tell.",
      "Está acima da faixa. Pode haver boas razões: urgência, cidade distante, falta do produto. O processo da compra deve explicar.",
    ),
    inside: t("This is inside the range.", "Está dentro da faixa."),
    below: t(
      "This is below the range. Good, if somebody delivers at this price.",
      "Está abaixo da faixa. Ótimo, se alguém entrega por esse preço.",
    ),
  }[where];
  return (
    <>
      <h2>
        {t("Half of the prices are between", "Metade dos preços fica entre")}
      </h2>
      <p className="med-range">
        {price(fair.low)} <span>{t("and", "e")}</span> {price(fair.high)}
      </p>
      <Bar {...{ fair, paid, where }} />
      <p>
        {t(
          `The middle price for ${num(quantity)} units is `,
          `O preço mediano para ${num(quantity)} unidades é `,
        )}
        <b>{price(fair.middle)}</b>
        {t(
          ` per ${unit}, or ${money(fair.middle * quantity, "BRL")} in total.`,
          ` por ${unit}, ou ${money(fair.middle * quantity, "BRL")} no total.`,
        )}
      </p>
      {verdict && <p className="med-verdict">{verdict}</p>}
      {fair.clamped && (
        <p className="med-warn">
          {t(
            `Few purchases had this quantity. The range is for ${num(fair.used)} units, the nearest we can support.`,
            `Quase ninguém comprou essa quantidade. A faixa vale para ${num(fair.used)} unidades, a mais próxima que os dados sustentam.`,
          )}
        </p>
      )}
      {thin(medicine) && (
        <p className="med-warn">
          {t(
            `Thin evidence: only ${medicine.buyers} buyers. Look for other prices too.`,
            `Poucos dados: só ${medicine.buyers} compradores. Procure também outros preços.`,
          )}
        </p>
      )}
      <dl className="med-facts">
        <div>
          <dt>{t("Purchases", "Compras")}</dt>
          <dd>
            {num(medicine.purchases)}{" "}
            <small>
              {t(
                `by ${num(medicine.buyers)} buyers`,
                `de ${num(medicine.buyers)} compradores`,
              )}
            </small>
          </dd>
        </div>
        <div>
          <dt>{t("Latest", "Mais recente")}</dt>
          <dd>{date(medicine.latest)}</dd>
        </div>
        <div>
          <dt>{t("Legal ceiling", "Teto legal")}</dt>
          <dd>
            {ceiling ? (
              <>
                {price(ceiling.low)} {t("to", "a")} {price(ceiling.high)}{" "}
                <small>
                  {ceiling.products === 1
                    ? t(
                        "one product, by state tax",
                        "um produto, conforme o ICMS",
                      )
                    : t(
                        `${ceiling.products} products, each with its own`,
                        `${ceiling.products} produtos, cada um com o seu`,
                      )}
                </small>
              </>
            ) : (
              <small>{t("No match found", "Não encontrado")}</small>
            )}
          </dd>
        </div>
      </dl>
      <div className="med-actions">
        <button className="cta" onClick={copy}>
          {copied ? <Check size={16} /> : <Copy size={16} />}
          {copied
            ? t("Copied", "Copiado")
            : t("Copy for the purchase file", "Copiar para o processo")}
        </button>
        <a className="cta" href={rowsLink(medicine.code)}>
          <Download size={16} />
          {t("Original rows (CSV)", "Registros originais (CSV)")}
        </a>
      </div>
      {medicine.records.length > 0 && (
        <p className="med-records">
          {t(
            "Public purchases that paid close to the middle price: ",
            "Compras públicas que pagaram perto do preço mediano: ",
          )}
          {medicine.records.map((r, i) => (
            <React.Fragment key={r}>
              {i > 0 && ", "}
              <External href={recordLink(r)}>
                {t("record ", "registro ")}
                {i + 1}
              </External>
            </React.Fragment>
          ))}
          .{" "}
          <small>
            {t(
              "The government site may ask you to show you are a person.",
              "O site do governo pode pedir para você provar que é uma pessoa.",
            )}
          </small>
        </p>
      )}
    </>
  );
}

function Bar({ fair, paid, where }) {
  const { t } = useText();
  const shown = where && where !== "unit" ? paid : null;
  const least = Math.min(fair.low, shown ?? fair.low) * 0.8;
  const most = Math.max(fair.high, shown ?? fair.high) * 1.12;
  const at = (v) => (100 * (v - least)) / (most - least) + "%";
  return (
    <div className="med-bar" aria-hidden="true">
      <i
        style={{
          left: at(fair.low),
          width: `calc(${at(fair.high)} - ${at(fair.low)})`,
        }}
      />
      <b style={{ left: at(fair.middle) }}>
        <small>{t("middle", "mediana")}</small>
      </b>
      {shown && (
        <em style={{ left: at(shown) }}>
          <small>{t("yours", "o seu")}</small>
        </em>
      )}
    </div>
  );
}

const test = study["test on July to December 2026"];
const { reference, "plain median": plain, "BPS alone": bps } = test;
const { published, spread, money: worth, estimates } = study;
const facts = spread.explained["all together"].explained;
const usualGap = spread["upper over lower quarter"] - 1;
const band = (from) =>
  estimates["by estimate"].find((r) => r["estimate over reference"][0] === from)
    .unsold;

function Answer() {
  const { t, num, percent } = useText();
  return (
    <>
      <p className="med-answer">
        {t(
          `Public records can give a fair range for ${num(published.medicines)} medicines. We read what ${num(published.buyers)} public buyers in Brazil paid in the last 12 months. For a typical medicine, the upper quarter of prices starts ${percent(usualGap)} above the lower quarter. Quantity, region, date and the kind of buyer and purchase explain only about ${percent(facts)} of the differences.`,
          `Os registros públicos permitem uma faixa justa para ${num(published.medicines)} remédios. Lemos quanto ${num(published.buyers)} compradores públicos do Brasil pagaram nos últimos 12 meses. No caso típico, o quarto mais caro dos preços começa ${percent(usualGap)} acima do quarto mais barato. Quantidade, região, data e o tipo de comprador e de compra explicam só cerca de ${percent(facts)} das diferenças.`,
        )}
      </p>
      <p>
        {t(
          "It is for a buyer with one afternoon, a citizen with a contract in hand and an auditor with a long list. Type a medicine and a quantity.",
          "Serve para quem compra e só tem uma tarde, para quem lê um contrato e para quem audita uma lista longa. Digite o remédio e a quantidade.",
        )}
      </p>
    </>
  );
}

function Uses() {
  const { t } = useText();
  const cards = [
    [
      t("You buy for a small town", "Você compra para uma cidade pequena"),
      t(
        "Copy the range into the purchase file, next to your other prices. If your estimate sits right at the middle price, read the next section first.",
        "Copie a faixa para o processo, ao lado dos seus outros preços. Se a sua estimativa estiver colada na mediana, leia antes a próxima seção.",
      ),
    ],
    [
      t("You read a contract", "Você lê um contrato"),
      t(
        "Type the price in the contract. If it is above the range, ask the city for the price research in the purchase file. A high price is a question. It is not proof.",
        "Digite o preço do contrato. Se estiver acima da faixa, peça à prefeitura a pesquisa de preços do processo. Preço alto é uma pergunta. Não é prova.",
      ),
    ],
    [
      t("You audit purchases", "Você audita compras"),
      t(
        "Start with the prices furthest above the range and the largest quantities. Check the unit first: a box typed as one tablet looks like a high price.",
        "Comece pelos preços mais acima da faixa e pelas maiores quantidades. Confira antes a unidade: uma caixa digitada como comprimido parece preço alto.",
      ),
    ],
  ];
  return (
    <section>
      <h2>{t("What to do with the range", "O que fazer com a faixa")}</h2>
      <div className="med-cards">
        {cards.map(([title, text]) => (
          <div className="panel" key={title}>
            <h3>{title}</h3>
            <p>{text}</p>
          </div>
        ))}
      </div>
      <Low />
    </section>
  );
}

// The chart: how often nobody sold, by the buyer's own estimate.
function Low() {
  const { t, pt, num, percent } = useText();
  const rows = estimates["by estimate"].filter((r) => r.items >= 100);
  const top = Math.max(...rows.map((r) => r.unsold));
  const times = (v) => num(v, v % 1 ? (v % 0.5 ? 2 : 1) : 0);
  return (
    <>
      <h2>
        {t(
          "An estimate at the middle price is often too low",
          "Estimativa igual à mediana muitas vezes é baixa demais",
        )}
      </h2>
      <p>
        {t(
          `We followed ${num(estimates["items compared"])} medicine items in a random set of ${num(estimates.purchases)} purchases from July to December 2026. When the buyer's estimate was just below our middle price, ${percent(band(0.75))} found no seller. At 1.25 to 1.5 times the middle price, ${percent(band(1.25))} found none, and the price paid was still close to the middle.`,
          `Acompanhamos ${num(estimates["items compared"])} itens de remédio em ${num(estimates.purchases)} compras sorteadas de julho a dezembro de 2026. Quando a estimativa do comprador ficou pouco abaixo da nossa mediana, ${percent(band(0.75))} não tiveram vendedor. Entre 1,25 e 1,5 vez a mediana, ${percent(band(1.25))} não tiveram, e o preço pago ainda ficou perto da mediana.`,
        )}
      </p>
      <table className="med-chart">
        <thead>
          <tr>
            <th scope="col">
              {t("Estimate ÷ our middle price", "Estimativa ÷ nossa mediana")}
            </th>
            <th scope="col">
              {t("Items with no seller", "Itens sem vendedor")}
            </th>
            <th scope="col">{t("Paid ÷ middle price", "Pago ÷ mediana")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const [from, to] = r["estimate over reference"];
            return (
              <tr key={from}>
                <th scope="row">
                  {times(from)} {t("to", "a")} {times(to)}
                </th>
                <td>
                  <span className="med-share">
                    <i style={{ width: (80 * r.unsold) / top + "%" }} />
                    <b>{percent(r.unsold)}</b>
                  </span>
                </td>
                <td>{num(r["paid over reference, median"], 2)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p>
        {t(
          "This shows what happened together, not what caused it. A low estimate also caps the price paid. We only see purchases where something was sold, so the true shares are higher.",
          "Isso mostra o que aconteceu junto, não a causa. A estimativa baixa também limita o preço pago. Só vemos compras em que algo foi vendido, então as parcelas reais são maiores.",
        )}
      </p>
    </>
  );
}

function Trust() {
  const { t, num, percent, money } = useText();
  const hand = study["read by hand"];
  const read = hand.right + hand.wrong + hand["cannot tell"];
  const pair = test["reference, same purchases as BPS"];
  const billions = (v) => money(v / 1e9, "BRL", 1) + t(" billion", " bilhões");
  const rows = [
    [t("This range", "Esta faixa"), reference["typical error"]],
    [
      t(
        "The simple median of the same records",
        "A mediana simples dos mesmos registros",
      ),
      plain["typical error"],
    ],
    [
      t(
        `The Ministry of Health price bank alone (this range: ${percent(pair["typical error"])} on the same purchases)`,
        `Só o Banco de Preços em Saúde (esta faixa: ${percent(pair["typical error"])} nas mesmas compras)`,
      ),
      bps["typical error"],
    ],
    [
      t(
        `The buyer's own estimate (this range: ${percent(estimates["typical error of the reference"])} on the same purchases)`,
        `A estimativa do próprio comprador (esta faixa: ${percent(estimates["typical error of the reference"])} nas mesmas compras)`,
      ),
      estimates["typical error of the buyer's estimate"],
    ],
  ];
  return (
    <section>
      <h2>{t("How far can you trust it?", "Até onde dá para confiar?")}</h2>
      <p>
        {t(
          `We hid July to December 2026 and built the range only from the 12 months before each month. Then we compared it with ${num(reference.purchases)} real purchases. The table shows how far each guess was from the price paid, in the typical case.`,
          `Escondemos julho a dezembro de 2026 e montamos a faixa só com os 12 meses anteriores a cada mês. Depois comparamos com ${num(reference.purchases)} compras reais. A tabela mostra a distância de cada palpite até o preço pago, no caso típico.`,
        )}
      </p>
      <div className="med-table">
        <table>
          <tbody>
            {rows.map(([name, error]) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                <td>{percent(error)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="med-list">
        <li>
          {t(
            `Half of new prices should fall inside the range. In fact ${percent(reference.inside)} did. If every buyer counts the same, it is ${percent(reference["inside, buyers equal"])}. So the range is a little too narrow, most of all for those who buy little.`,
            `Metade dos preços novos deveria cair dentro da faixa. Na prática, foram ${percent(reference.inside)}. Se cada comprador contar igual, são ${percent(reference["inside, buyers equal"])}. Ou seja, a faixa é um pouco estreita, principalmente para quem compra pouco.`,
          )}
        </li>
        <li>
          {t(
            `We read ${read} matches by hand. ${hand.wrong} were wrong. For ${hand["cannot tell"]} more, the record does not say enough. So the error rate is between ${percent(hand.wrong / read, 1)} and ${percent((hand.wrong + hand["cannot tell"]) / read)}.`,
            `Lemos ${read} registros um a um. ${hand.wrong} estavam errados. Em outros ${hand["cannot tell"]}, o registro não diz o bastante. O erro fica entre ${percent(hand.wrong / read, 1)} e ${percent((hand.wrong + hand["cannot tell"]) / read)}.`,
          )}
        </li>
        <li>
          {t(
            "The records do not say how far the delivery was, how urgent it was or how the city pays. We cannot adjust for that.",
            "Os registros não dizem a distância da entrega, a urgência nem como a cidade paga. Isso não dá para ajustar.",
          )}
        </li>
      </ul>
      <h2>{t("What is it worth?", "Quanto isso vale?")}</h2>
      <p>
        {t(
          `The purchases we tested add up to ${billions(worth["value awarded, R$"])}. If each price above the range had been the middle price, ${percent(worth.share, 1)} of that value would be freed (between ${percent(worth["share range"][0], 1)} and ${percent(worth["share range"][1], 1)}). In cities it is ${percent(worth["by level"].M.share, 1)}. For tablets and capsules, the same money would cover ${num(worth["extra tablets and capsules"] / 1e6)} million more units.`,
          `As compras testadas somam ${billions(worth["value awarded, R$"])}. Se cada preço acima da faixa fosse a mediana, ${percent(worth.share, 1)} desse valor ficaria livre (entre ${percent(worth["share range"][0], 1)} e ${percent(worth["share range"][1], 1)}). Nas cidades, ${percent(worth["by level"].M.share, 1)}. Em comprimidos e cápsulas, o mesmo dinheiro cobriria mais ${num(worth["extra tablets and capsules"] / 1e6)} milhões de unidades.`,
        )}
      </p>
      <p>
        {t(
          "Most of these awards are price registrations: the quantity is a maximum, not what was bought. So this is a share of value awarded, not cash in hand. It also leaves out shortages and lots nobody sold. Some of these higher prices had good reasons.",
          "A maioria é registro de preços: a quantidade é um máximo, não o que foi comprado. Por isso é uma parcela do valor contratado, não dinheiro em caixa. Também ficam fora a falta de remédio e os itens sem vendedor. Parte desses preços maiores teve bons motivos.",
        )}
      </p>
    </section>
  );
}

function Method() {
  const { t, tr, num, date } = useText();
  return (
    <>
      <details>
        <summary>{tr("Method & sources")}</summary>
        <p>
          {t(
            `Two purchases are the same thing only if the catalog code (CATMAT), the unit and the content are equal. A tablet is never compared with a box. Each buyer counts once per medicine, whatever its number of purchases. The price is adjusted for quantity and for the region of the buyer. A medicine needs 5 different buyers in 12 months. Under ${enoughBuyers}, we say the evidence is thin.`,
            `Duas compras são a mesma coisa só se o código do catálogo (CATMAT), a unidade e o conteúdo forem iguais. Comprimido nunca é comparado com caixa. Cada comprador conta uma vez por remédio, não importa quantas compras fez. O preço é ajustado pela quantidade e pela região de quem compra. O remédio precisa de 5 compradores diferentes em 12 meses. Com menos de ${enoughBuyers}, avisamos que há poucos dados.`,
          )}
        </p>
        <p>
          {t(
            `The page covers ${num(published.purchases)} purchases from ${date(published.from)} to ${date(published.to)}. A price ten times away from the others is left out as a likely unit error. Medicine names are in Portuguese, as in the federal catalog. To see and filter single purchases, use Medicamentos Transparentes, by Transparência Brasil. It is a free price basket built from the national portal.`,
            `A página cobre ${num(published.purchases)} compras de ${date(published.from)} a ${date(published.to)}. Preço dez vezes distante dos outros fica fora, como provável erro de unidade. Para ver e filtrar compra por compra, use o Medicamentos Transparentes, da Transparência Brasil. É uma cesta de preços gratuita, feita com os dados do portal nacional.`,
          )}
        </p>
        <p>
          {t(
            "The legal ceiling is the highest price allowed for sales to government. Each registered product has its own. We match by substance, strength and form, so check the exact product. Federal buyers follow rule IN 65/2021. It gives priority to official price systems and to similar public contracts of the last year, and asks for three prices or more. Cities can have their own rules.",
            "O teto legal é o maior preço permitido na venda ao governo. Cada produto registrado tem o seu. Cruzamos por substância, dose e forma, então confira o produto exato. Compradores federais seguem a IN 65/2021. Ela dá prioridade aos sistemas oficiais de preços e a contratações públicas similares do último ano, e pede três preços ou mais. Cidades podem ter regras próprias.",
          )}
        </p>
        <SourceList
          items={[
            [
              t(
                "Compras.gov.br · Open data, prices paid",
                "Compras.gov.br · Dados abertos, preços praticados",
              ),
              "https://dadosabertos.compras.gov.br/swagger-ui/index.html",
            ],
            [
              t(
                "Ministry of Health · Banco de Preços em Saúde",
                "Ministério da Saúde · Banco de Preços em Saúde",
              ),
              "https://dadosabertos.saude.gov.br/dataset/bps",
            ],
            [
              t(
                "Anvisa · CMED price ceilings",
                "Anvisa · Lista de preços da CMED",
              ),
              "https://www.gov.br/anvisa/pt-br/assuntos/medicamentos/cmed/precos",
            ],
            [
              "Transparência Brasil · Medicamentos Transparentes",
              "https://medicamentos.transparencia.org.br/",
            ],
            [
              "IN SEGES/ME 65/2021",
              "https://www.gov.br/compras/pt-br/acesso-a-informacao/legislacao/instrucoes-normativas/instrucao-normativa-seges-me-no-65-de-7-de-julho-de-2021",
            ],
            [
              t(
                "Full study, tests and limits",
                "Estudo completo, testes e limites",
              ),
              repository + "research/medicine-reference.md",
            ],
            [
              t(
                "All ranges in one file (JSON)",
                "Todas as faixas em um arquivo (JSON)",
              ),
              file,
            ],
          ]}
        />
      </details>
      <Note>
        {t(
          "This is not legal or procurement advice. A price above the range does not mean anybody did wrong. We name no buyer and no company.",
          "Isto não é orientação jurídica nem de compras. Preço acima da faixa não quer dizer que alguém errou. Não citamos comprador nem empresa.",
        )}
      </Note>
    </>
  );
}
