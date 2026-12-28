import type { Person } from '../../../shared/types';
import type { AppContext, ViewController } from '../main';
import { BRANCHES, type BranchKey } from '../data';
import { countryOfPlace, escapeHtml, lifespanLabel } from '../util';

// Background sources. Every general-history statement on this page was checked against the
// linked article; every statement about our own family comes from the cited research on the
// named person's page. Kept in one place so prose and "Further reading" stay in sync.
const W = {
	pella: 'https://en.wikipedia.org/wiki/Pella,_Iowa',
	afscheiding: 'https://en.wikipedia.org/wiki/1834_Dutch_Reformed_Church_split',
	dutchAmericans: 'https://en.wikipedia.org/wiki/Dutch_Americans',
	saxons: 'https://en.wikipedia.org/wiki/Saxon_Lutheran_immigration_of_1838%E2%80%9339',
	oldLutherans: 'https://en.wikipedia.org/wiki/Old_Lutherans',
	lcms: 'https://en.wikipedia.org/wiki/Lutheran_Church_%E2%80%93_Missouri_Synod',
	concordia: 'https://en.wikipedia.org/wiki/Concordia,_Missouri',
	germanAmericans: 'https://en.wikipedia.org/wiki/German_Americans',
	posen: 'https://en.wikipedia.org/wiki/Province_of_Posen',
	potato: 'https://en.wikipedia.org/wiki/European_potato_failure',
	homestead: 'https://en.wikipedia.org/wiki/Homestead_Acts',
};

interface Mover {
	p: Person;
	from: string;
	to: string;
}

/** External source link. `label` is trusted markup (it may contain entities like &ndash;). */
function link(label: string, url: string): string {
	return `<a class="wiki-link" href="${url}" target="_blank" rel="noopener">${label}</a>`;
}

function chips(movers: Mover[], limit: number): string {
	const picks = movers
		.filter((m) => m.p.birthYear)
		.sort((a, b) => (a.p.birthYear ?? 0) - (b.p.birthYear ?? 0))
		.slice(0, limit);
	if (!picks.length) return '';
	return `<div class="person-chips">${picks
		.map(
			(m) =>
				`<button class="person-chip" data-person="${m.p.id}"><span>${escapeHtml(
					m.p.name,
				)}</span><span class="chip-yr">${escapeHtml(lifespanLabel(m.p) || '')}</span></button>`,
		)
		.join('')}</div>`;
}

interface BranchTally {
	key: BranchKey;
	label: string;
	color: string;
	count: number;
}

/** Which family branches a set of movers belong to, biggest first (excluding 'root'). */
function branchesOf(movers: Mover[], branchOf: Map<string, BranchKey>): BranchTally[] {
	const counts = new Map<BranchKey, number>();
	for (const m of movers) {
		const b = branchOf.get(m.p.id) ?? 'root';
		if (b === 'root') continue;
		counts.set(b, (counts.get(b) ?? 0) + 1);
	}
	return [...counts.entries()]
		.sort((a, b) => b[1] - a[1])
		.map(([key, count]) => ({ key, label: BRANCHES[key].label, color: BRANCHES[key].color, count }));
}

/** Render the branches as coloured pills naming which lines of the family made this crossing. */
function branchPills(tallies: BranchTally[]): string {
	if (!tallies.length) return '';
	return `<div class="branch-pills"><span class="bp-intro">In our tree:</span>${tallies
		.map(
			(t) =>
				`<span class="branch-pill" style="--bc:${t.color}"><span class="bp-dot"></span>${escapeHtml(
					t.label,
				)} <span class="bp-ct">${t.count}</span></span>`,
		)
		.join('')}</div>`;
}

export function createHistoryView(ctx: AppContext): ViewController {
	const { data } = ctx;
	const el = document.createElement('div');
	el.className = 'history-view';

	const ctryOf = (place?: string): string | null => countryOfPlace(data, place);
	const movers: Mover[] = [];
	for (const p of data.people) {
		const from = ctryOf(p.birth?.place);
		const to = ctryOf(p.death?.place);
		if (from && to && from !== to) movers.push({ p, from, to });
	}
	const dutch = movers.filter((m) => m.from === 'Netherlands' && m.to === 'United States');
	const german = movers.filter(
		(m) => (m.from === 'Germany' || m.from === 'Poland') && m.to === 'United States',
	);
	const overseas = movers.filter((m) => m.to === 'United States');

	const dutchBranches = branchesOf(dutch, data.branchOf);
	const germanBranches = branchesOf(german, data.branchOf);

	/** A clickable name for an ancestor mentioned in the prose (plain text if not in the tree). */
	const who = (id: string, label: string): string =>
		data.personById.has(id)
			? `<a class="goto-link" data-person="${id}" href="#">${escapeHtml(label)}</a>`
			: escapeHtml(label);

	el.innerHTML = `
	<div class="history-inner">
		<header class="history-hero">
			<p class="eyebrow">Historical Context</p>
			<h2>Why They Crossed the Ocean</h2>
			<p class="lede">At least ${overseas.length} people in this tree were born in Europe and died in the United States. They did not come in one wave. The earliest sailed with two famous religious emigrations &mdash; the Saxon Lutherans of 1838&ndash;39 and the Dutch <em>Seceders</em> who founded Pella in 1847 &mdash; and others followed kin over the next seventy years, the last of them around 1913.</p>
		</header>

		<section class="era-card">
			<div class="era-body">
				<h3>The Dutch: Pella and After</h3>
				<p>In 1847 some 800 Dutch immigrants led by Dominee Hendrik P. Scholte settled a stretch of Iowa prairie they named ${link(
					'Pella',
					W.pella,
				)}. Many were <em>Seceders</em> &mdash; people who had left the Dutch Reformed Church in the ${link(
					'Afscheiding of 1834',
					W.afscheiding,
				)} and met social contempt and economic hardship for it &mdash; and the ${link(
					'potato failure',
					W.potato,
				)} of the mid-1840s made life at home harder still.</p>
				<p class="era-family">Three households in <em>this</em> tree are on the 1847 passenger lists: ${who(
					'I272780756243',
					'Jan van Maren',
				)} and ${who('I272780761759', 'Gerrit van der Wilt')} with their families on the <em>Pieter Floris</em>, and ${who(
					'I272780753875',
					'Jan den Burger',
				)}&rsquo;s family on the <em>Maasstroom</em>. Others came later to join the settled colony: ${who(
					'I272780756185',
					'Epke Alberts Roorda',
				)} brought his family from Dantumawoude, Friesland, in 1857, and ${who(
					'I272780692340',
					'Albertus Lourens',
				)} and ${who(
					'I272780692368',
					'Aartje Snetselaar',
				)} left Gelderland about 1913 for a farm near Prairie City &mdash; long after the religious quarrel was over, drawn by land and by the Dutch community already there.</p>
				${branchPills(dutchBranches)}
				${chips(dutch, 8)}
			</div>
			<aside class="era-side">
				<div class="era-stat"><span class="es-num">${dutch.length}</span><span class="es-lab">ancestors, Netherlands &rarr; USA</span></div>
				<div class="era-stat"><span class="es-num">1847&ndash;1913</span><span class="es-lab">from the first Pella ships to the last arrival</span></div>
				<div class="era-stat"><span class="es-num">Pella</span><span class="es-lab">Marion County, Iowa &mdash; their hub in our tree</span></div>
			</aside>
		</section>

		<section class="era-card">
			<div class="era-body">
				<h3>The Germans: Saxons, Hanoverians and Their Pastors</h3>
				<p>The German lines came from several different states, for different reasons. The oldest crossing is the ${link(
					'Saxon Lutheran emigration of 1838&ndash;39',
					W.saxons,
				)}: followers of Pastor Martin Stephan who left Saxony to practise a strictly confessional Lutheranism, sailed from Bremen in five ships, and reached New Orleans in January 1839. Most went on to Perry County, Missouri; about 120 stayed in St. Louis. These Saxons were among the founders of the ${link(
					'Lutheran Church&ndash;Missouri Synod',
					W.lcms,
				)}, organized in Chicago on 26 April 1847.</p>
				<p class="era-family">${who('I272780754522', 'Gottfried Daniel Harnisch')} and his son ${who(
					'I272780754264',
					'Johann Adolph',
				)} were on one of those ships, the <em>Olbers</em>, and stayed in St. Louis. A second group were farm families from the Kingdom of Hannover who settled the German colony around ${link(
					'Concordia',
					W.concordia,
				)} in Lafayette County, Missouri: the widow ${who(
					'I272780754558',
					'Dorothea Sprengel',
				)} brought her children, including ${who(
					'I272780754477',
					'Sophie Charlotte Frerking',
				)}, from Esperke to New Orleans on the <em>General Washington</em> in 1845, and the Stuenkels and Scharnhorsts were their neighbours. The Hagemanns of Hohenassel in Brunswick went to St. Louis, and ${who(
					'I272780754178',
					'Fredrick Bruggemann',
				)} of Schaumburg-Lippe to Indianapolis.</p>
				<p class="era-family">The family also produced Lutheran pastors who served these immigrants: ${who(
					'I272780754292',
					'Philip Anton Weyel',
				)}, from Herborn in Nassau, was a travelling missionary among German settlers in Will County, Illinois, by 1850, and ${who(
					'I272780754239',
					'Charles Moritz Noack',
				)}, born in the Province of Posen in 1858, later served at Arlington Heights, Illinois.</p>
				${branchPills(germanBranches)}
				${chips(german, 8)}
			</div>
			<aside class="era-side">
				<div class="era-stat"><span class="es-num">${german.length}</span><span class="es-lab">ancestors, German lands &rarr; USA</span></div>
				<div class="era-stat"><span class="es-num">1839</span><span class="es-lab">the first arrival we can date &mdash; the Harnisches at New Orleans</span></div>
				<div class="era-stat"><span class="es-num">Missouri</span><span class="es-lab">St. Louis and Concordia &mdash; their first homes in our tree</span></div>
			</aside>
		</section>

		<section class="factors">
			<h3>What Pushed &mdash; and Pulled &mdash; Them</h3>
			<div class="factor-grid">
				<div class="factor">
					<h4>Faith</h4>
					<p>The two earliest groups left over religion: the Saxon Lutherans of 1838&ndash;39 and the Dutch ${link(
						'Seceders',
						W.afscheiding,
					)} of 1847. The later arrivals joined churches those pioneers had already built.</p>
				</div>
				<div class="factor">
					<h4>Hunger &amp; land</h4>
					<p>The ${link(
						'potato failure',
						W.potato,
					)} of the mid-1840s struck the Netherlands and the German states as well as Ireland. Many ancestors here were day laborers and small farmers with little prospect of land at home.</p>
				</div>
				<div class="factor">
					<h4>Family already there</h4>
					<p>Most crossings in this tree followed someone. Some of the Roorda children went to Iowa before their parents did, and the Lourens family arrived in a Dutch community two generations old.</p>
				</div>
				<div class="factor">
					<h4>The pull of the prairie</h4>
					<p>The ${link(
						'Homestead Act of 1862',
						W.homestead,
					)} opened land further west, and the next generation moved with it &mdash; from Missouri and Illinois into Kansas and Nebraska.</p>
				</div>
			</div>
		</section>

		<section class="history-note">
			<p><strong>A note on &ldquo;Poland.&rdquo;</strong> Two ancestors appear on the map in present-day Poland but were Prussian subjects from German-speaking Protestant families: the Noacks came from Wronke and Karge in the ${link(
				'Province of Posen',
				W.posen,
			)}, and Auguste Prietzel from Gr&uuml;nberg in Silesia (now Zielona G&oacute;ra). Prussia was also the home of the ${link(
				'Old Lutherans',
				W.oldLutherans,
			)}, who emigrated in the 1830s and 1840s rather than accept the king&rsquo;s merged state church &mdash; but nothing found so far ties our Noacks or Prietzels to that movement: they married in the regular Evangelical parish in 1847 and were still in Posen in 1858.</p>
		</section>

		<section class="history-note subtle">
			<p><strong>A note on dates and certainty.</strong> The tree itself records where each ancestor was born and died, not when they sailed. The ships and years named above come from passenger lists, obituaries and local histories cited on each person&rsquo;s page (open a name to see them); where no such record has been found, this page says nothing. The Lourens arrival &ldquo;about 1913&rdquo; is inferred from an obituary and two birth records, not from a passenger list. You can see every ocean-crosser, oldest to youngest, in the <a class="goto-link" data-goto="stats" href="#">Ocean Crossers</a> list on the Statistics page.</p>
		</section>

		<section class="reading">
			<h3>Further Reading</h3>
			<div class="reading-grid">
				<div class="reading-col">
					<h4>The Dutch story</h4>
					<ul>
						<li>${link('Pella, Iowa', W.pella)}</li>
						<li>${link('The Secession of 1834 (Afscheiding)', W.afscheiding)}</li>
						<li>${link('Dutch Americans', W.dutchAmericans)}</li>
					</ul>
				</div>
				<div class="reading-col">
					<h4>The German story</h4>
					<ul>
						<li>${link('Saxon Lutheran immigration of 1838&ndash;39', W.saxons)}</li>
						<li>${link('Lutheran Church&ndash;Missouri Synod', W.lcms)}</li>
						<li>${link('Concordia, Missouri', W.concordia)}</li>
						<li>${link('Old Lutherans', W.oldLutherans)}</li>
						<li>${link('Province of Posen', W.posen)}</li>
						<li>${link('German Americans', W.germanAmericans)}</li>
					</ul>
				</div>
				<div class="reading-col">
					<h4>The wider picture</h4>
					<ul>
						<li>${link('The European potato failure', W.potato)}</li>
						<li>${link('The Homestead Acts', W.homestead)}</li>
					</ul>
				</div>
			</div>
		</section>

		<footer class="history-foot">
			<p>Background history is summarized from the linked articles; what is said about our own ancestors comes from the sources cited on their individual pages.</p>
		</footer>
	</div>`;

	el.querySelectorAll<HTMLElement>('a[data-person]').forEach((node) =>
		node.addEventListener('click', (e) => e.preventDefault()),
	);

	el.querySelectorAll('[data-person]').forEach((node) =>
		node.addEventListener('click', () => ctx.openPerson((node as HTMLElement).dataset.person!)),
	);

	el.querySelectorAll<HTMLElement>('[data-goto]').forEach((node) =>
		node.addEventListener('click', (e) => {
			e.preventDefault();
			ctx.showView(node.dataset.goto as 'stats');
		}),
	);

	return { el };
}
