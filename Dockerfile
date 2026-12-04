FROM nginx:alpine
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY nginx/demo-headers.conf /etc/nginx/snippets/demo-headers.conf
COPY site/ /usr/share/nginx/html
