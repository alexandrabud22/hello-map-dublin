from rest_framework.pagination import PageNumberPagination

# Lists show 20 records per page, but a client can ask for more with
# ?page_size= (for example the map, which needs every point at once).
class HeritagePagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 500
