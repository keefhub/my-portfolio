-- Content: the site content production showed while it was still a static site.
--
-- Follows 20261202010000_seed_site_content.sql, which only filled empty tables and has already been
-- applied to SIT. That file is history and is left as it was; this one does the work on a database
-- that already holds content. On an empty database the two together give the same result as this one alone.
--
-- Source: the content written into the components on the master branch (hero, about, experience, tech
-- stack, projects, certifications). The blog is not included.
--
-- This MERGES, so it works on an empty database and on one that already holds content:
--   * An entry that already exists (same title and company for experience, same category for tech
--     stack, same title for projects, same name for certifications, compared ignoring case and
--     surrounding spaces) is brought to this content and keeps its id and the id-based links to it.
--   * An entry that does not exist is added.
--   * The profile is replaced by this content, its photo included.
--   * Nothing is ever deleted. Entries that are not listed here are left exactly as they are.
-- Entries changed by this are marked "not live" and show on the public site after the next Publish.
-- Running it twice gives the same result.
--
-- Images are the files in public/ (/icons, /certs, /profile), so no upload to Storage is needed.

-- Profile (hero, about, contact links). The footer on master carried a placeholder email
-- (keith@example.com); the hero's real address is used.
insert into profile (id, data)
values ('main', $json${
  "name": "Keith Lim",
  "headline": "Software engineer by profession — plant lover, coffee enthusiast, and photographer at heart.",
  "about": [
    "Software engineer by profession, but a plant lover, coffee enthusiast, and someone who enjoys taking photos.",
    "Whether it's learning new technologies or cracking jokes, or figuring out why my code's not working or what my plant is thinking. I find joy solving problems no matter how little, whether it's tucked inside lines of code or deep under potting soil.",
    "Oh yes, and my name is Keith or Keef if you'd prefer"
  ],
  "photo": "/profile/placeholder.jpg",
  "email": "limy0313@e.ntu.edu.sg",
  "resumeLink": "/resume.pdf",
  "socialLinks": [
    {
      "label": "Visit GitHub profile",
      "url": "https://github.com/keefhub"
    },
    {
      "label": "Visit LinkedIn profile",
      "url": "https://linkedin.com/in/yylim-keith"
    }
  ]
}$json$::jsonb)
on conflict (id) do update set data = excluded.data, updated_at = now();

-- Experience, newest first.
with seed as (
  select v.id, v.position, v.data::jsonb as data
  from (values
  ('10e87600-3274-4a73-8602-7ecdd4c43c30', 0, $json${
  "year": "2024",
  "title": "Software Engineer",
  "company": "NCS",
  "duration": "Jul 2024 - Present",
  "description": "Worked on full stack development with ASP.NET Core, Angular, and C#.",
  "details": [
    "Built and deployed full-stack web applications with ASP.NET Core (4.8 and 8), C#, Bootstrap, and Angular 18.",
    "Designed and implemented SQL stored procedures and managed database schema in Microsoft SQL Server.",
    "Proactively collaborated with cross-functional teams (locally and offshore) to gather requirements and deliver high-quality software solutions.",
    "First job, but loaded with experience and lots to learn!"
  ]
}$json$),
  ('3a0b60e0-83e8-420e-8b4a-dbd88feecf19', 1, $json${
  "year": "2023",
  "title": "Software Engineer Intern",
  "company": "ST Engineering Defence Aerospace",
  "duration": "Jan 2023 - Aug 2023",
  "description": "Built web apps with Outsystem and automation with Python.",
  "details": [
    "Developed interactive dashboards to track its software licensing assets with Outsystem",
    "Scripted automation with Python (Selenium)",
    "Operations of aerospace industry is complex and interesting! What's more interesting is to learn about the magnitude of their software licensing assets."
  ]
}$json$),
  ('9120549b-c02f-45c0-8beb-cedb2815d3d9', 2, $json${
  "year": "2022",
  "title": "IT Intern",
  "company": "Dimerco Express Group",
  "duration": "May 2022 - Aug 2022",
  "description": "Developed process automation and assisted in IT support.",
  "details": [
    "Developed process automation for its finance and billing team with UI Bot.",
    "Managed IT hardware and supported users with IT issues.",
    "Interesting experience, learnt a lot about the logistics industry, finance, and billing system!"
  ]
}$json$),
  ('1bcce43d-ae25-4c05-862d-b4046ff24536', 3, $json${
  "year": "2020",
  "title": "Bachelor's in Electrical and Electronic Engineering (Honours)",
  "company": "Nanyang Technological University",
  "duration": "Aug 2020 - May 2024",
  "description": "Specialized in Computer Engineering, focusing on software development.",
  "details": [
    "Modules include - Introduction to Data Science and Artificial Intelligence, Data Structure & Algorithm, Software Engineering, Database Systems, Web Application Design, Information Security.",
    "Final Year Project: Developed mobile app for personalized travel itinerary using OpenAI API, React Native, and Javascript.",
    "Director of Digital Imaging for Welfare Services Club.",
    "Had fun as well :)"
  ]
}$json$)
  ) as v(id, position, data)
),
refreshed as (
  update experience t
  set position = s.position, data = s.data, updated_at = now()
  from seed s
  where lower(btrim(t.data->>'title')) = lower(btrim(s.data->>'title')) and lower(btrim(t.data->>'company')) = lower(btrim(s.data->>'company'))
  returning t.id
)
insert into experience (id, position, data)
select s.id, s.position, s.data
from seed s
where not exists (select 1 from experience t where lower(btrim(t.data->>'title')) = lower(btrim(s.data->>'title')) and lower(btrim(t.data->>'company')) = lower(btrim(s.data->>'company')))
on conflict (id) do update set position = excluded.position, data = excluded.data, updated_at = now();

-- Tech stack.
with seed as (
  select v.id, v.position, v.data::jsonb as data
  from (values
  ('719ca2b6-59f6-478f-883f-91f2b100a98a', 0, $json${
  "category": "Frontend",
  "tools": [
    {
      "name": "React",
      "icon": "/icons/react.png"
    },
    {
      "name": "Angular",
      "icon": "/icons/angular.png"
    }
  ]
}$json$),
  ('bb2a099f-4540-4baf-8ac0-d94910bdaecc', 1, $json${
  "category": "Backend",
  "tools": [
    {
      "name": "Node.js",
      "icon": "/icons/node.png"
    },
    {
      "name": "ASP.NET Core",
      "icon": "/icons/dotnet.png"
    }
  ]
}$json$),
  ('0cdb623c-ceb7-4940-80ac-ee1d60da21a7', 2, $json${
  "category": "Database",
  "tools": [
    {
      "name": "MySQL",
      "icon": "/icons/mysql.png"
    },
    {
      "name": "MS SQL",
      "icon": "/icons/sqlserver.png"
    }
  ]
}$json$),
  ('0758a43c-c2e4-44be-8ac1-18a2bccf8deb', 3, $json${
  "category": "Languages",
  "tools": [
    {
      "name": "C#",
      "icon": "/icons/csharp.png"
    },
    {
      "name": "JavaScript",
      "icon": "/icons/javascript.png"
    },
    {
      "name": "TypeScript",
      "icon": "/icons/typescript.png"
    }
  ]
}$json$)
  ) as v(id, position, data)
),
refreshed as (
  update tech_categories t
  set position = s.position, data = s.data, updated_at = now()
  from seed s
  where lower(btrim(t.data->>'category')) = lower(btrim(s.data->>'category'))
  returning t.id
)
insert into tech_categories (id, position, data)
select s.id, s.position, s.data
from seed s
where not exists (select 1 from tech_categories t where lower(btrim(t.data->>'category')) = lower(btrim(s.data->>'category')))
on conflict (id) do update set position = excluded.position, data = excluded.data, updated_at = now();

-- Projects.
with seed as (
  select v.id, v.position, v.data::jsonb as data
  from (values
  ('59abc10b-cdd7-4386-8f30-78292b6336f8', 0, $json${
  "title": "Prime Unity Electronics Pte Ltd",
  "shortDesc": "Responsive corporate site for a semiconductor supplier, built and deployed with Next.js SSR.",
  "description": [
    "Problem statement: Client needed a clean, professional online presence to showcase their semiconductor sourcing services.",
    "Built and deployed a static corporate site with Next.js and SSR for performance, SEO, and responsive design.",
    "Embedded microsoft excel as product catalog for easy updates by client."
  ],
  "tech": [
    "Next.js",
    "Tailwind",
    "Vercel"
  ],
  "github": "",
  "demo": "https://www.primeunity.biz/"
}$json$),
  ('11d02c9e-e16f-4686-8377-5b1cbadeb152', 1, $json${
  "title": "Portfolio Website",
  "shortDesc": "A website highlighting my skills and projects — essentially, my interactive resume.",
  "description": [
    "Problem statement: Fear of missing out… many software engineers have a portfolio, so here's mine.",
    "Showcases my frontend skills with scroll animations, flip cards, and a fully responsive UI."
  ],
  "tech": [
    "Next.js",
    "Tailwind",
    "Framer Motion"
  ],
  "github": "https://github.com/keefhub/my-portfolio",
  "demo": ""
}$json$),
  ('de3a03a9-cbc1-45e9-8b6b-08108b38661e', 2, $json${
  "title": "Recipe Database",
  "shortDesc": "Full-stack recipe app with authentication and full CRUD functionality.",
  "description": [
    "Problem statement: My mum has too many recipes, but can't remember how to cook them all…",
    "Built with ASP.NET Core 8.0 (backend) and ReactJS (frontend)."
  ],
  "tech": [
    "React.js",
    "ASP.NET Core (8.0)",
    "C#",
    "MySQL",
    "Material UI"
  ],
  "github": "https://github.com/keefhub/C-projects",
  "demo": ""
}$json$),
  ('fa93aa70-f1f8-469f-8ebe-0303cfea4ee3', 3, $json${
  "title": "Mobile App for Travel Planning",
  "shortDesc": "Full-stack mobile app with auth, CRUD, and AI-powered planning.",
  "description": [
    "Problem statement: I love traveling but hate planning. Plus, I'm always looking for good recommendations.",
    "Built using React Native and Expo GO, backed by Firebase.",
    "Inspired by Xiao Hong Shu — users share their trips and plan future ones with AI support."
  ],
  "tech": [
    "React Native",
    "Javascript",
    "Firebase",
    "Gluestack UI"
  ],
  "github": "https://github.com/keefhub/final-year-project",
  "demo": ""
}$json$),
  ('c21dc838-fb17-4889-8574-e334c309b8c2', 4, $json${
  "title": "Web Application Design",
  "shortDesc": "Web portal for online purchase of fashion items.",
  "description": [
    "Built with a team of 2. No frameworks, just pure JS, HTML, and PHP.",
    "Implemented a shopping cart, user authentication, and a product catalog.",
    "Designed and planned the DB schema, wireframing, and UI/UX."
  ],
  "tech": [
    "Javascript",
    "PHP",
    "MySQL",
    "HTML",
    "CSS"
  ],
  "github": "https://github.com/keefhub/WebApp-Design",
  "demo": ""
}$json$),
  ('38193880-8ac7-4b07-85bd-9f8e94646512', 5, $json${
  "title": "Hackathon Project - CloudHacks 2023",
  "shortDesc": "1st Place winner at CloudHacks 2023.",
  "description": [
    "Built a GPT-style chatbot from a forked open-source repository using Flask.",
    "Awarded for innovation and technical execution during the competition."
  ],
  "tech": [
    "React",
    "Javascript",
    "Python Flask"
  ],
  "github": "https://github.com/keefhub/CloudHacks-Team11",
  "demo": ""
}$json$)
  ) as v(id, position, data)
),
refreshed as (
  update projects t
  set position = s.position, data = s.data, updated_at = now()
  from seed s
  where lower(btrim(t.data->>'title')) = lower(btrim(s.data->>'title'))
  returning t.id
)
insert into projects (id, position, data)
select s.id, s.position, s.data
from seed s
where not exists (select 1 from projects t where lower(btrim(t.data->>'title')) = lower(btrim(s.data->>'title')))
on conflict (id) do update set position = excluded.position, data = excluded.data, updated_at = now();

-- Certifications.
with seed as (
  select v.id, v.position, v.data::jsonb as data
  from (values
  ('44b65c43-9bae-4f1d-8970-4dd13b4af7be', 0, $json${
  "name": "Professional Scrum Developer",
  "icon": "/certs/scrum.png",
  "url": "https://www.credly.com/badges/7d656748-f230-421f-992b-2af88ce8c022/public_url"
}$json$),
  ('5bcc568c-60e1-4db8-8a5b-74f29fee4942', 1, $json${
  "name": "Google IT Automation with Python",
  "icon": "/certs/google-python.png",
  "url": "https://www.coursera.org/account/accomplishments/specialization/certificate/DGLR364HW5KZ"
}$json$),
  ('01956d66-7d91-4622-8717-1e9e49d79429', 2, $json${
  "name": "Certified Blockchain Developer",
  "icon": "/certs/blockchain.png",
  "url": "https://www.credential.net/04477db6-317c-456a-8894-ca7793d41df1#acc.pvAY1jq4"
}$json$)
  ) as v(id, position, data)
),
refreshed as (
  update certifications t
  set position = s.position, data = s.data, updated_at = now()
  from seed s
  where lower(btrim(t.data->>'name')) = lower(btrim(s.data->>'name'))
  returning t.id
)
insert into certifications (id, position, data)
select s.id, s.position, s.data
from seed s
where not exists (select 1 from certifications t where lower(btrim(t.data->>'name')) = lower(btrim(s.data->>'name')))
on conflict (id) do update set position = excluded.position, data = excluded.data, updated_at = now();
