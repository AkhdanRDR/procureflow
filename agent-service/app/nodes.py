
from app.state import AgentState


def parse_goal(state: AgentState):
    """Memahami perintah owner menggunakan LLM."""
    pass


def load_context(state: AgentState):
    """Mengambil data pesanan dan stok melalui Backend API."""
    pass


def request_quotes(state: AgentState):
    """Meminta penawaran harga kepada supplier."""
    pass


def await_quotes(state: AgentState):
    """Menunggu penawaran supplier melalui webhook."""
    pass


def optimize(state: AgentState):
    """Menyusun dan mengoptimalkan rencana pengadaan."""
    pass


def policy_check(state: AgentState):
    """Memeriksa rencana berdasarkan kebijakan procurement."""
    pass


def approval_gate(state: AgentState):
    """Meminta persetujuan owner terhadap rencana."""
    pass


def commit_pos(state: AgentState):
    """Menyimpan purchase order setelah disetujui."""
    pass


def send_pos(state: AgentState):
    """Mengirim purchase order kepada supplier."""
    pass


def summarize(state: AgentState):
    """Membuat ringkasan hasil proses procurement."""
    pass
