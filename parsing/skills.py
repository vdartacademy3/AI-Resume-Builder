"""Skill vocabulary and matching.

Each entry is ``canonical name -> extra aliases``. Matching is case-insensitive and respects
word boundaries, so "Java" does not match "JavaScript" and "R" is only matched as a standalone
token in skills lists (see :data:`LIST_ONLY_SKILLS`).
"""

from __future__ import annotations

import re
from functools import lru_cache

SKILL_ALIASES: dict[str, tuple[str, ...]] = {
    # Programming languages
    "Python": (),
    "Java": ("core java", "j2ee", "java ee"),
    "JavaScript": ("javascript", "java script", "ecmascript", "es6"),
    "TypeScript": (),
    "C": (),
    "C++": ("cpp",),
    "C#": ("c sharp", "csharp"),
    "Go": ("golang",),
    "Rust": (),
    "Ruby": (),
    "PHP": (),
    "Kotlin": (),
    "Swift": (),
    "Scala": (),
    "R": (),
    "MATLAB": (),
    "Perl": (),
    "Shell Scripting": ("bash", "shell script", "unix shell", "powershell"),
    "VBA": (),
    "COBOL": (),
    # Web and frameworks
    "HTML": ("html5",),
    "CSS": ("css3",),
    "React": ("react.js", "reactjs", "react js"),
    "Angular": ("angularjs", "angular.js"),
    "Vue.js": ("vue", "vuejs"),
    "Next.js": ("nextjs",),
    "Node.js": ("nodejs", "node js"),
    "Express.js": ("expressjs",),
    "Django": (),
    "Flask": (),
    "FastAPI": (),
    "Spring": ("spring framework", "spring mvc"),
    "Spring Boot": ("springboot",),
    "Hibernate": (),
    ".NET": ("dotnet", "asp.net", ".net core", "asp.net core"),
    "jQuery": (),
    "Bootstrap": (),
    "Tailwind CSS": ("tailwind",),
    "REST APIs": (
        "REST",
        "restful",
        "rest api",
        "restful services",
        "restful apis",
        "web services",
    ),
    "GraphQL": (),
    "Microservices": ("microservice",),
    "SOAP": (),
    "JSP": (),
    "Servlets": ("servlet",),
    "Struts": (),
    # Data, ML and AI
    "SQL": ("pl/sql", "t-sql", "plsql", "tsql"),
    "MySQL": (),
    "PostgreSQL": ("postgres",),
    "Oracle": ("oracle db", "oracle database"),
    "SQL Server": ("ms sql", "mssql", "microsoft sql server"),
    "MongoDB": ("mongo",),
    "Redis": (),
    "Cassandra": (),
    "DynamoDB": (),
    "Elasticsearch": (),
    "NoSQL": (),
    "Machine Learning": ("ML",),
    "Deep Learning": (),
    "Data Science": (),
    "Data Analysis": ("data analytics",),
    "Natural Language Processing": ("nlp",),
    "Computer Vision": (),
    "Generative AI": ("genai", "llm", "large language models"),
    "TensorFlow": (),
    "Keras": (),
    "PyTorch": (),
    "scikit-learn": ("sklearn", "scikit learn"),
    "Pandas": (),
    "NumPy": (),
    "Spark": ("apache spark", "pyspark"),
    "Hadoop": ("hdfs", "mapreduce"),
    "Hive": (),
    "Kafka": ("apache kafka",),
    "Airflow": ("apache airflow",),
    "ETL": (),
    "Data Warehousing": ("data warehouse",),
    "Data Modeling": ("data modelling",),
    "Power BI": ("powerbi",),
    "Tableau": (),
    "Excel": ("ms excel", "microsoft excel", "advanced excel"),
    "Statistics": ("statistical analysis",),
    "Snowflake": (),
    "Databricks": (),
    "Informatica": (),
    "SSIS": (),
    "SSRS": (),
    "SAS": (),
    "SPSS": (),
    # Cloud and DevOps
    "AWS": ("amazon web services",),
    "Azure": ("microsoft azure",),
    "Google Cloud": ("gcp", "google cloud platform"),
    "Docker": (),
    "Kubernetes": ("k8s",),
    "Terraform": (),
    "Ansible": (),
    "Jenkins": (),
    "CI/CD": ("ci cd", "continuous integration", "continuous delivery"),
    "Git": (),
    "GitHub": (),
    "GitLab": (),
    "Bitbucket": (),
    "SVN": (),
    "Linux": ("unix",),
    "Maven": (),
    "Gradle": (),
    "Nginx": (),
    "DevOps": (),
    # Testing and QA
    "Selenium": (),
    "JUnit": (),
    "TestNG": (),
    "Cucumber": (),
    "Postman": (),
    "Jest": (),
    "Unit Testing": (),
    "Manual Testing": (),
    "Automation Testing": ("test automation",),
    "Regression Testing": (),
    "UAT": ("user acceptance testing",),
    "Performance Testing": ("jmeter", "loadrunner"),
    # Business analysis and project management
    "Business Analysis": ("business analyst",),
    "Requirements Gathering": ("requirement gathering", "requirements elicitation"),
    "BRD": ("business requirements document", "business requirement document"),
    "FRD": ("functional requirements document", "functional specifications", "fsd", "srs"),
    "User Stories": ("user story",),
    "Use Cases": ("use case",),
    "Gap Analysis": (),
    "Process Mapping": ("process modeling", "process modelling", "bpmn"),
    "UML": (),
    "Wireframing": ("wireframes", "mockups", "mock-ups"),
    "JAD Sessions": ("jad",),
    "Stakeholder Management": ("stakeholder analysis",),
    "Change Management": (),
    "Risk Management": (),
    "Project Management": ("project manager",),
    "Program Management": (),
    "Product Management": ("product manager",),
    "Agile": ("agile methodology", "agile methodologies"),
    "Scrum": ("scrum master",),
    "Kanban": (),
    "SAFe": (),
    "Waterfall": (),
    "SDLC": (),
    "JIRA": ("jira",),
    "Confluence": (),
    "MS Visio": ("visio",),
    "MS Project": ("microsoft project",),
    "Rally": (),
    "PMP": (),
    "Six Sigma": ("lean six sigma",),
    "ITIL": (),
    # Enterprise platforms
    "Salesforce": ("sfdc",),
    "SAP": (),
    "ServiceNow": (),
    "Workday": (),
    "Guidewire": (),
    "Duck Creek": (),
    "SharePoint": (),
    "Dynamics 365": ("microsoft dynamics",),
    # Design
    "Figma": (),
    "Adobe XD": (),
    "Photoshop": ("adobe photoshop",),
    "Illustrator": ("adobe illustrator",),
    "UI/UX Design": ("ui/ux", "ux design", "ui design", "user experience"),
    "AutoCAD": (),
    # Mobile
    "Android": (),
    "iOS": (),
    "React Native": (),
    "Flutter": (),
    # Security and networking
    "Cybersecurity": ("cyber security", "information security"),
    "Networking": ("tcp/ip",),
    "OAuth": (),
    # Business, finance and office
    "Accounting": (),
    "Financial Analysis": ("financial modeling", "financial modelling"),
    "Budgeting": (),
    "Forecasting": (),
    "Tally": (),
    "QuickBooks": (),
    "GST": (),
    "Taxation": (),
    "Auditing": (),
    "Digital Marketing": (),
    "SEO": ("search engine optimization",),
    "Content Writing": (),
    "Sales": (),
    "CRM": (),
    "Recruitment": ("talent acquisition", "recruiting"),
    "Customer Service": ("customer support",),
    # Human resources
    "Sourcing": ("candidate sourcing", "boolean search", "headhunting"),
    "Onboarding": ("employee onboarding", "induction"),
    "Payroll": ("payroll processing", "payroll management"),
    "Employee Relations": ("employee engagement", "grievance handling"),
    "HR Operations": ("hr operations", "human resources operations", "hr generalist"),
    "HRMS": ("hris", "human resource management system"),
    "Performance Management": ("performance appraisal", "appraisals", "kra", "kpi setting"),
    "Compensation and Benefits": ("compensation & benefits", "benefits administration"),
    "Training and Development": ("learning and development", "learning & development"),
    "Statutory Compliance": ("labour law", "labor law", "labour laws", "labor laws"),
    "Employer Branding": (),
    # Marketing
    "Social Media Marketing": ("social media", "smm", "social media management"),
    "SEM": ("search engine marketing", "google ads", "ppc", "pay per click", "adwords"),
    "Email Marketing": ("mailchimp",),
    "Content Marketing": (),
    "Copywriting": ("copy writing",),
    "Brand Management": ("branding", "brand strategy"),
    "Market Research": ("market analysis", "competitor analysis", "competitive analysis"),
    "Campaign Management": ("marketing campaigns", "campaign planning"),
    "Marketing Automation": ("hubspot", "marketo"),
    "Google Analytics": ("ga4",),
    "Lead Generation": ("lead gen", "demand generation"),
    "Event Management": ("event planning",),
    "Public Relations": ("media relations",),
    "Product Marketing": ("go-to-market", "gtm strategy"),
    # Sales
    "Business Development": ("business development executive", "new business development"),
    "B2B Sales": ("b2b sales executive", "b2b sales manager"),
    "B2C Sales": (),
    "Inside Sales": ("tele sales", "telesales"),
    "Field Sales": (),
    "Cold Calling": ("cold calls",),
    "Account Management": ("key account management", "key accounts"),
    "Client Relationship Management": ("client relationship", "relationship management"),
    "Sales Pipeline Management": ("pipeline management", "sales pipeline"),
    "Channel Sales": ("channel partners", "channel management", "dealer management"),
    "Retail Sales": ("retail store sales", "store sales"),
    "Target Achievement": ("sales targets", "revenue targets", "quota attainment"),
    # Finance and accounts
    "Accounts Payable": ("vendor payments",),
    "Accounts Receivable": ("receivables", "debt collection", "payment collection"),
    "Bookkeeping": ("book keeping",),
    "Bank Reconciliation": ("bank reconciliations", "account reconciliation", "brs"),
    "General Ledger": ("gl accounting", "ledger management"),
    "Financial Reporting": ("financial statements", "p&l", "balance sheet"),
    "MIS Reporting": ("mis reports", "mis"),
    "TDS": ("tax deducted at source",),
    "Cost Accounting": ("costing",),
    "Variance Analysis": (),
    "IFRS": ("ind as",),
    "Credit Analysis": ("credit appraisal", "credit assessment"),
    # Operations
    "Vendor Management": ("supplier management",),
    "Procurement": ("purchasing", "sourcing and procurement"),
    "Supply Chain Management": ("supply chain",),
    "Logistics": (),
    "Inventory Management": ("inventory control", "stock management"),
    "Data Entry": (),
    "MS Office": ("microsoft office", "ms-office"),
    "PowerPoint": ("ms powerpoint",),
    "Word": ("ms word", "microsoft word"),
    # Professional skills
    "Communication": ("communication skills",),
    "Leadership": (),
    "Teamwork": ("team player", "team work"),
    "Problem Solving": ("problem-solving",),
    "Time Management": (),
    "Critical Thinking": (),
    "Negotiation": (),
    "Presentation Skills": (),
}

# Everything listed before business analysis is a technical skill (languages, frameworks, data,
# cloud, DevOps, testing). Used to tell technical from non-technical profiles.
_NAMES = list(SKILL_ALIASES)
TECHNICAL_SKILLS = frozenset(_NAMES[: _NAMES.index("Business Analysis")]) | {
    "Salesforce",
    "SAP",
    "ServiceNow",
    "Android",
    "iOS",
    "React Native",
    "Flutter",
    "Cybersecurity",
    "Networking",
    "OAuth",
    "AutoCAD",
}


def role_type(skills) -> str:
    """``technical`` when at least a third of the skills are technical, else ``non_technical``."""
    names = [s for s in skills or [] if s]
    if not names:
        return ""
    technical = sum(1 for s in names if s in TECHNICAL_SKILLS)
    return "technical" if technical * 3 >= len(names) else "non_technical"


# Very short or ambiguous names that are only trusted inside an explicit skills list.
LIST_ONLY_SKILLS = {"C", "R", "Go", "Word", "Sales", "Rally", "Communication", "Statistics"}
# Acronyms that are also ordinary words in lower case ("rest", "ml"); matched exactly.
CASE_SENSITIVE_ALIASES = {"ML", "REST"}


def _alias_pattern(alias: str) -> str:
    escaped = re.escape(alias).replace(r"\ ", r"[\s\-]+")
    return rf"(?<![\w.+#]){escaped}(?![\w+#]|\.(?=\w))"


@lru_cache(maxsize=1)
def _compiled():
    compiled = []
    for canonical, aliases in SKILL_ALIASES.items():
        names = {canonical, *aliases}
        insensitive = [a for a in names if a not in CASE_SENSITIVE_ALIASES]
        sensitive = [a for a in names if a in CASE_SENSITIVE_ALIASES]
        patterns = []
        if insensitive:
            patterns.append(
                re.compile("|".join(_alias_pattern(a) for a in insensitive), re.IGNORECASE)
            )
        if sensitive:
            patterns.append(re.compile("|".join(_alias_pattern(a) for a in sensitive)))
        compiled.append((canonical, patterns))
    return compiled


def find_skills(text: str, include_list_only: bool = False) -> list[str]:
    """Return canonical skill names found in ``text``, ordered by first appearance."""
    if not text:
        return []
    found = []
    for canonical, patterns in _compiled():
        if canonical in LIST_ONLY_SKILLS and not include_list_only:
            continue
        positions = [m.start() for p in patterns for m in [p.search(text)] if m]
        if positions:
            found.append((min(positions), canonical))
    return [name for _, name in sorted(found)]


def skills_from_resume(full_text: str, skills_section: str = "") -> list[str]:
    """Combine vocabulary matches from the whole resume with the explicit skills section."""
    ordered = find_skills(skills_section, include_list_only=True) if skills_section else []
    for skill in find_skills(full_text):
        if skill not in ordered:
            ordered.append(skill)
    return ordered


def normalize_skill_list(values) -> list[str]:
    """Normalize free-text skills (e.g. from a job form) onto canonical names where possible."""
    result = []
    for value in values:
        value = str(value).strip()
        if not value:
            continue
        matches = find_skills(value, include_list_only=True)
        candidates = matches or [value]
        for candidate in candidates:
            if candidate.lower() not in {item.lower() for item in result}:
                result.append(candidate)
    return result
