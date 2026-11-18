"use client";

/** Demo sidebar for the global admin shell; product nav uses MainSidebar + SidebarRoutes. */
export function TestSidebar() {
  const sidebarConfig = {
    brand: {
      logo: "🏢",
      // The platform console is ours, so it carries our name (his section 9).
      title: "Darify",
    },
    menu: [
      {
        label: "Dashboard",
        icon: "📊",
        active: true,
        notification: null as number | null,
      },
      {
        label: "Companies",
        icon: "🏢",
        active: false,
        notification: null,
      },
      {
        label: "Users",
        icon: "👥",
        active: false,
        notification: null,
      },
      {
        label: "Reports",
        icon: "📈",
        active: false,
        notification: null,
      },
    ],
    style: {
      background: "#f9f7f2",
      activeColor: "#f2cc63",
      textColor: "#333333",
      hoverColor: "#e6e0d3",
      borderRadius: "12px",
      fontFamily: "Inter, sans-serif",
    },
  };

  return (
    <aside
      style={{
        background: sidebarConfig.style.background,
        borderRadius: sidebarConfig.style.borderRadius,
        fontFamily: sidebarConfig.style.fontFamily,
        minHeight: "100vh",
        width: "260px",
        boxShadow: "0 2px 24px 0 rgba(0,0,0,0.04)",
        display: "flex",
        flexDirection: "column",
        padding: "24px 0 16px 0",
      }}
      className="property-global-sidebar"
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "12px",
          padding: "0 32px 32px 32px",
        }}
      >
        <span style={{ fontSize: "2rem" }}>{sidebarConfig.brand.logo}</span>
        <span
          style={{
            fontWeight: 700,
            fontSize: "1.5rem",
            color: sidebarConfig.style.textColor,
          }}
        >
          {sidebarConfig.brand.title}
        </span>
      </div>

      <nav style={{ flex: 1 }}>
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {sidebarConfig.menu.map((item) => (
            <li key={item.label} style={{ marginBottom: "8px" }}>
              <a
                href="#"
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "16px",
                  padding: "12px 32px",
                  borderRadius: sidebarConfig.style.borderRadius,
                  background: item.active
                    ? sidebarConfig.style.activeColor
                    : "transparent",
                  color: sidebarConfig.style.textColor,
                  fontWeight: item.active ? 600 : 500,
                  fontSize: "1.08rem",
                  transition: "background 0.2s, color 0.2s",
                  cursor: "pointer",
                }}
                onMouseOver={(e) => {
                  e.currentTarget.style.background =
                    sidebarConfig.style.hoverColor;
                }}
                onMouseOut={(e) => {
                  e.currentTarget.style.background = item.active
                    ? sidebarConfig.style.activeColor
                    : "transparent";
                }}
              >
                <span style={{ fontSize: "1.35rem" }}>{item.icon}</span>
                <span>{item.label}</span>
                {item.notification ? (
                  <span
                    style={{
                      marginLeft: "auto",
                      background: "#f2cc63",
                      color: "#fff",
                      borderRadius: "999px",
                      fontSize: "0.85rem",
                      fontWeight: 600,
                      padding: "2px 10px",
                      minWidth: "28px",
                      textAlign: "center",
                    }}
                  >
                    {item.notification}
                  </span>
                ) : null}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div
        style={{
          marginTop: "auto",
          padding: "24px 32px 0 32px",
          display: "flex",
          alignItems: "center",
          gap: "12px",
        }}
      >
        <div
          style={{
            width: "40px",
            height: "40px",
            borderRadius: "50%",
            background: "#e6e0d3",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontWeight: 700,
            fontSize: "1.2rem",
            color: sidebarConfig.style.textColor,
          }}
        >
          A
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 600, color: sidebarConfig.style.textColor }}>
            User
          </div>
          <div style={{ fontSize: "0.95rem", color: "#888" }}>
            Signed in
          </div>
        </div>
        <button
          type="button"
          style={{
            background: "#fff",
            border: "none",
            borderRadius: "8px",
            padding: "6px 12px",
            fontWeight: 500,
            color: sidebarConfig.style.textColor,
            cursor: "pointer",
            boxShadow: "0 1px 4px 0 rgba(0,0,0,0.04)",
          }}
        >
          Logout
        </button>
      </div>
    </aside>
  );
}
